import { readFileSync } from 'node:fs';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { BEISPIEL_LV, BEISPIEL_PROJEKTE, type BLv, gaebXml } from '../../src/beispiel/generator.ts';
import { BEISPIEL_KOMBI, BEISPIEL_STAND } from '../../src/beispiel/projekt.ts';
import { leseRegeln } from '../../src/kern/katalog/regeln.ts';
import { waehle } from '../../src/kern/lv/auswahl.ts';
import { berechne, tiefenstufeVon } from '../../src/kern/lv/berechnung.ts';
import { leseFormel, mitWerten, rechne } from '../../src/kern/lv/formel.ts';
import { type Antworten, mitVerfahren, passendeFragen } from '../../src/kern/lv/fragen.ts';
import { leseHaltungsliste } from '../../src/kern/lv/haltungsliste.ts';
import { leseLangtexte } from '../../src/kern/lv/langtext.ts';
import { planAlsHaltungen, setzeAnschluss, setzeSchacht, streckenlaenge } from '../../src/kern/lv/plan.ts';
import { leseRegelwerk } from '../../src/kern/lv/regelwerk.ts';
import { type Haltung, HALTUNG_LEER, type LvPosition, nummeriere, type Plan, PLAN_LEER, schaetze } from '../../src/kern/lv/stand.ts';
import { Dez } from '../../src/kern/zahl.ts';
import { speicherAblage } from '../../src/speicher/dienst.ts';
import { MIGRATIONEN } from '../../src/speicher/migrationen.ts';
import { type ProjektDetail, ProjektDienst } from '../../src/speicher/projekt.ts';

const datei = (n: string) => readFileSync(new URL(`../../regeln/${n}.yaml`, import.meta.url), 'utf8');
const [fragen, mengen, leistungen] = [datei('fragen'), datei('mengen'), datei('leistungen')];
const langtextText = datei('langtexte');
const r = leseRegelwerk(fragen, mengen, leistungen);
const b = (s: string) => new TextEncoder().encode(s);
const h = (n: Partial<Haltung>): Haltung => ({ ...HALTUNG_LEER, id: 'x', von: 'A', bis: 'B', laenge: '10', dn: '250', werkstoff: 'PP', tiefeAnfang: '2', tiefeEnde: '2', anschluesse: '0', ...n });
const mengeVon = (a: Antworten, hs: Haltung[], id: string) => berechne(r, a, hs).bedarf.find((x) => x.id === id)?.menge?.toString() ?? null;

describe('Formeln', () => {
  const w = { a: new Dez(2), b: new Dez(3), leer: null };
  it.each([['a + b * 2', '8'], ['(a + b) * 2', '10'], ['a ^ b', '8'], ['10 - a - b', '5'], ['max(a, b)', '3'], ['aufrunden(b / a)', '2'], ['a > b', '0'], ['a < b', '1'], ['-a + 1', '-1'], ['a / 0', null], ['leer * 0', null], ['fremd + 1', null]])('%s = %s', (f, e) => expect(rechne(leseFormel(f), w)?.toString() ?? null).toBe(e));
  it.each(['a +', '(a', 'a b', 'alert(a)', 'max(a)', 'a.b', 'a; b'])('lehnt „%s“ ab', (f) => expect(() => leseFormel(f)).toThrow(/Formel/));
  it('setzt Zahlen mit den nötigen Klammern ein', () => expect(mitWerten(leseFormel('a * (b - 1) / leer'), w)).toBe('2,00 × (3,00 − 1) ÷ ?'));
});

describe('Regeldateien', () => {
  it('verwenden nur bekannte Einheiten und Leistungsbereiche', () => {
    const k = leseRegeln(datei('merkmale')), einheiten = new Set(k.einheiten.values()), bereiche = k.bereiche.map((x) => x.name);
    for (const l of r.leistungen) { expect(einheiten, l.id).toContain(l.einheit); expect(bereiche, l.id).toContain(l.titel); }
    expect(new Set(r.leistungen.map((l) => l.id)).size).toBe(r.leistungen.length);
  });
  it('melden Tippfehler in Verweisen', () => {
    expect(() => leseRegelwerk(fragen, mengen, leistungen.replace('{umleitung: ja}', '{umleitng: ja}'))).toThrow('umleitng');
    expect(() => leseRegelwerk(fragen, mengen, leistungen.replace('{umleitung: ja}', '{umleitung: jaa}'))).toThrow('jaa');
    expect(() => leseRegelwerk(fragen, mengen.replace('dn / 1000', 'dnn / 1000'), leistungen)).toThrow('dnn');
  });
  it('tragen den Status „fachlich zu prüfen“', () => expect(r.status).toContain('fachlich zu prüfen'));
  it('Fragen erscheinen nur, wenn sie passen', () => {
    const id = (a: Antworten) => passendeFragen(r, a).map((f) => f.id);
    expect(id({})).not.toContain('altkanal_dn');
    expect(id({ art: 'Erneuerung in neuer Trasse', altkanal: 'Verdämmen' })).toContain('altkanal_dn');
    // Eine alte Antwort auf eine nicht mehr gestellte Frage wirkt nicht weiter.
    expect(id({ art: 'Neubau', altkanal: 'Verdämmen' })).not.toContain('altkanal_dn');
  });
});

describe('Mengen, von Hand nachgerechnet', () => {
  // Abnahmefall: 5 Haltungen, Grundwasser, 10 Anschlüsse. Grabenbreite DN 250: 1,20 × 0,25 + 2 × 0,35 + 2 × 0,10 = 1,20 m; DN 300: 1,26 m.
  const m = (id: string) => mengeVon(BEISPIEL_STAND.antworten, BEISPIEL_STAND.haltungen, id);
  it.each([
    // 40×1,2×1,65 + 45,5×1,2×1,85 + 38×1,2×2,15 + 50×1,2×2,65 = 79,20 + 101,01 + 98,04 + 159,00
    ['aushub|über 1,75 bis 3,50 m', '437.25'],
    // 26,5 × 1,26 × (3,75 − 0,60)
    ['aushub|über 3,50 bis 5,00 m', '105.18'],
    // 2 × (40×2,25 + 45,5×2,45 + 38×2,75 + 50×3,25 + 26,5×3,75)
    ['verbau', '1135.7'],
    // Sohle tiefer als 2,60 m nur bei den Haltungen 3 bis 5: ⌈38/8⌉ + ⌈50/8⌉ + ⌈26,5/8⌉
    ['wasser_vor', '16'],
    // 173,5 × 1,60 + 26,5 × 1,66 + Anschlüsse 60 × 1,50 = 277,60 + 43,99 + 90,00
    ['asphalt_auf', '411.59'],
    ['rohr|DN 250|Steinzeug', '173.5'], ['rohr|DN 300|Steinzeug', '26.5'], ['an_rohr|DN 150', '60'], ['an_kanal', '10'],
    // 60 × 1,10 × (2,15 − 0,60) = 102,30
    ['an_aushub', '102.3'],
    ['abdeckung', '6'], ['suchgraben', '6'], ['verdichtung', '4'], ['verkehr', '5'],
    // Aushub 644,73 − eingebaut 251,97
    ['abfuhr', '392.76'],
  ])('%s = %s', (id, e) => expect(m(id)).toBe(e));

  it('Aushub = wieder eingebaut + abgefahren', () => expect(new Dez(m('aushub|über 1,75 bis 3,50 m')!).plus(m('aushub|über 3,50 bis 5,00 m')!).plus(m('an_aushub')!).minus(m('verfuellen')!).toString()).toBe(m('abfuhr')));
  it('jede Menge hat einen Rechenweg, dessen Teile die Menge ergeben', () => {
    for (const x of berechne(r, BEISPIEL_STAND.antworten, BEISPIEL_STAND.haltungen).bedarf) {
      expect(x.nachweis.length, x.id).toBeGreaterThan(0);
      const summe = x.nachweis.reduce((s, n) => s.plus(n.ergebnis.split(' ')[0]!.replace(/\./g, '').replace(',', '.')), new Dez(0));
      expect(summe.toString(), x.id).toBe(x.menge!.toString());
    }
  });
  it('Verbau erst oberhalb der Grenztiefe', () => {
    // Grabentiefe 1,10 + 0,15 = 1,25 ist noch nicht darüber
    expect(mengeVon({}, [h({ tiefeAnfang: '1.1', tiefeEnde: '1.1' })], 'verbau')).toBeNull();
    // 1,26 m: 2 × 10 × 1,26
    expect(mengeVon({}, [h({ tiefeAnfang: '1.11', tiefeEnde: '1.11' })], 'verbau')).toBe('25.2');
  });
  it('fehlende Angaben lassen die Menge leer und werden benannt, nie null oder null Euro', () => {
    const x = berechne(r, { belag: 'Asphalt' }, [h({ tiefeEnde: '' }), h({ von: 'B', bis: 'C' })]).bedarf.find((y) => y.leistung.id === 'aushub' && y.menge === null)!;
    expect(x.fehlt).toEqual(['Haltung A bis B: Tiefe am Ende']);
    expect(berechne(r, {}, [h({})]).bedarf.find((y) => y.leistung.id === 'aushub')!.fehlt).toEqual(['Haltung A bis B: Oberfläche und Oberbau']);
  });
  it('unbekannte Bedingungen werden offene Punkte, verneinte und nicht gestellte nicht', () => {
    const t = (a: Antworten) => berechne(r, a, [h({})]).offen.map((o) => o.text).join('\n');
    expect(t({})).toContain('„Umleitung beschildern und vorhalten“');
    expect(t({ sperrung: 'Vollsperrung', umleitung: null })).toContain('„Umleitung beschildern und vorhalten“');
    expect(t({ sperrung: 'halbseitige Sperrung' })).not.toContain('Umleitung');
    expect(t({ art: 'Neubau' })).not.toContain('Altkanal');
  });
  it('Annahmen werden verwendet und genannt', () => {
    const e = berechne(r, { boden: 'teilweise', belag: 'Unbefestigt' }, [h({})]);
    expect(e.offen).toContainEqual({ art: 'annahme', text: 'Welcher Anteil ist einbaufähig? Angenommen: 50 %.' });
    // Verfüllen: 10 × 1,20 × (2,15 − 0,75) = 16,80, davon 50 %
    expect(e.bedarf.find((x) => x.id === 'verfuellen')!.menge!.toString()).toBe('8.4');
  });
  it('Grundwasser unter der Sohle braucht keine Wasserhaltung', () => {
    const e = berechne(r, { grundwasser: 'ja', grundwasserstand: '5' }, [h({})]);
    expect(e.bedarf.some((x) => x.leistung.titel === 'Wasserhaltung')).toBe(false);
    expect(e.offen.some((o) => o.text.includes('unter allen Grabensohlen'))).toBe(true);
  });
  it('getrennte Lose rechnen getrennt', () => {
    const e = berechne(r, { system: 'beide', lose: 'ja', leitungen: '2' }, [h({ kanal: 'Schmutzwasser' }), h({ kanal: 'Regenwasser', von: 'R1', bis: 'R2', laenge: '30' }), h({ von: 'C', bis: 'D' })]);
    expect(e.bedarf.filter((x) => x.leistung.id === 'rohr').map((x) => [x.los, x.menge!.toString()])).toEqual([['Los Schmutzwasser', '10'], ['Los Regenwasser', '30']]);
    expect(e.bedarf.filter((x) => x.leistung.id === 'be')).toHaveLength(2);
    expect(e.bedarf.filter((x) => x.leistung.id === 'suchgraben')).toHaveLength(1);
    expect(e.offen.some((o) => o.text.includes('fehlt die Kanalart'))).toBe(true);
  });
  it('abweichende Schachtzahl gilt und wird erklärt', () => {
    const e = berechne(r, { schaechte_neu: '1' }, [h({})]).bedarf.find((x) => x.leistung.id === 'schacht')!;
    expect([e.menge!.toString(), e.hinweise.length]).toEqual(['1', 1]);
    expect(mengeVon({ schaechte_neu: '0' }, [h({})], 'abdeckung')).toBeNull();
  });
  it('Tiefenstufen an den Grenzen', () => expect(['1.75', '1.76', '5', '5.01'].map((t) => tiefenstufeVon(new Dez(t), r.tiefenstufen))).toEqual(['bis 1,75 m', 'über 1,75 bis 3,50 m', 'über 3,50 bis 5,00 m', 'über 5,00 m']));
});

describe('Sanierung', () => {
  const k = (a: Antworten = {}, hs = BEISPIEL_KOMBI.haltungen) => berechne(r, { ...BEISPIEL_KOMBI.antworten, ...a }, hs);
  const m = (id: string, los = 'Los Sanierung|') => k().bedarf.find((x) => x.id === los + id)?.menge?.toString() ?? null;
  it.each([
    // Haltungen S3 bis S5: 62 + 48,5; S5 bis S6: 35; S6 bis S7: 54
    ['liner|DN 300', '110.5'], ['liner|DN 600|Eiprofil', '35'], ['san_reinigen|DN 250', '54'], ['san_tv', '199.5'], ['san_dicht', '199.5'],
    // Anschlüsse 6 − 1 stillgelegt + 4 + 0
    ['liner_oeffnen', '9'], ['liner_hut', '9'], ['liner_verpressen', null],
    ['liner_ende|DN 300', '4'], ['liner_statik', '3'], ['san_probe', '3'],
    ['rep_kurzliner|DN 300', '1'], ['rep_kurzliner|DN 250', '3'], ['rep_manschette|DN 250', '2'], ['rep_roboter|DN 250', null],
    // ⌈199,5 / 40⌉ Tage; 3 × π × 1,00 × 2,50
    ['san_vorflut', '5'], ['sch_beschichten', '23.56'], ['sch_dicht', '3'], ['sch_gerinne', null], ['san_einragend', '2'], ['san_wurzeln', '12'], ['san_ablagerung', null],
  ])('%s = %s', (id, e) => expect(m(id)).toBe(e));
  it('offene Bauweise zählt nur ihre eigenen Haltungen, Schächte und Anschlüsse', () => {
    const o = 'Los Offene Bauweise|';
    expect(['rohr|DN 250|Steinzeug', 'abdeckung', 'an_kanal', 'verdichtung', 'verkehr'].map((x) => m(x, o))).toEqual(['85.5', '3', '5', '2', '3']);
    const allein = berechne(r, BEISPIEL_KOMBI.antworten, BEISPIEL_KOMBI.haltungen.slice(0, 2)).bedarf;
    for (const x of allein.filter((y) => y.leistung.fuer.length === 1)) expect(m(x.id, o), x.id).toBe(x.menge!.toString());
  });
  it('ohne eigenes Los: gemeinsame Leistungen nur einmal, Bauzeit aus beiden Teilen', () => {
    const e = k({ lose_sanierung: 'nein' });
    expect(e.bedarf.every((x) => x.los === '')).toBe(true);
    expect(new Set(e.bedarf.map((x) => x.id)).size).toBe(e.bedarf.length);
    expect(e.bedarf.filter((x) => x.leistung.id === 'be')).toHaveLength(1);
    // (85,5 / 8 + 199,5 / 40) / 5 = 3,135 → 4 Wochen, davon offene Bauweise 85,5 / 8 / 5 = 2,14 → 3
    expect(['verkehr', 'zufahrt', 'abfluss'].map((i) => e.bedarf.find((x) => x.id === i)!.menge!.toString())).toEqual(['4', '3', '3']);
    expect(e.offen.map((o) => o.text).join()).toContain('Davon offene Bauweise: 3 Wochen.');
  });
  it('reine Sanierung: keine Leistungen und keine Fragen der offenen Bauweise', () => {
    const hs = BEISPIEL_KOMBI.haltungen.slice(2), e = berechne(r, {}, hs);
    expect(e.bedarf.filter((x) => !x.leistung.fuer.includes('Schlauchliner') && !x.leistung.fuer.includes('Reparatur'))).toEqual([]);
    expect(e.offen.map((o) => o.text).join()).not.toMatch(/Aushub|Graben|Verbau|Schächte der Haltungsliste/);
    const f = (h: Haltung[]) => new Set(passendeFragen(r, mitVerfahren({}, h)).map((x) => x.abschnitt));
    expect([...f(hs)]).toEqual(['Allgemein', 'Verkehr und Baustelle', 'Sanierung vorbereiten', 'Schlauchliner', 'Schachtsanierung und Prüfung']);
    expect([...f(BEISPIEL_STAND.haltungen)]).toEqual(['Allgemein', 'Verkehr und Baustelle', 'Kanal', 'Boden und Grundwasser', 'Anschlüsse', 'Schächte und Oberfläche']);
    expect(f(hs.slice(3))).not.toContain('Schlauchliner');
  });
  it('vier Lose aus Kanalart und Bauweise, einmalige Leistungen nur einmal', () => {
    const e = k({ system: 'beide', lose: 'ja' }, BEISPIEL_KOMBI.haltungen.map((x, i) => (i % 2 ? { ...x, kanal: 'Regenwasser' as const } : x)));
    expect([...new Set(e.bedarf.map((x) => x.los))]).toEqual(['Los Schmutzwasser, Offene Bauweise', 'Los Schmutzwasser, Sanierung', 'Los Regenwasser, Offene Bauweise', 'Los Regenwasser, Sanierung']);
    for (const i of ['suchgraben', 'san_wurzeln', 'sch_dicht']) expect(e.bedarf.filter((x) => x.leistung.id === i), i).toHaveLength(1);
  });
  it('fehlende Angaben werden gemeldet', () => {
    const [liner, rep] = [BEISPIEL_KOMBI.haltungen[2]!, BEISPIEL_KOMBI.haltungen[5]!];
    const e = berechne(r, {}, [{ ...liner, anschluesse: '' }, { ...rep, kurzliner: '', manschetten: '' }]);
    expect(e.bedarf.find((x) => x.id === 'liner_oeffnen')).toMatchObject({ menge: null, fehlt: ['Haltung S3 bis S4 (Längsrisse): Anzahl der Anschlüsse'] });
    expect(e.offen.some((o) => o.text.includes('S6 bis S7: Als Verfahren ist Reparatur gewählt'))).toBe(true);
    expect(e.offen.map((o) => o.text)).toContain('Welches Linersystem ist vorgesehen?');
  });
  it('Quellposition: Linerart, Wanddicke und Profil dürfen nicht widersprechen', () => {
    const b1 = k({ liner_statik: 'Vorgabe im LV', liner_wanddicke: '6' }).bedarf.filter((x) => x.leistung.id === 'liner');
    expect(b1[1]!.merkmale).toEqual({ Nennweite: 'DN 600', Profil: 'Eiprofil', Linerart: 'GFK-Schlauchliner UV', Wanddicke: '6 mm' });
    const q = (id: number, merkmale: Record<string, string>) => ({ id, name: `Schlauchliner ${id} einbauen`, einheit: 'm', merkmale, preisstand: '', hatPreis: true });
    const quellen = [q(1, { Nennweite: 'DN 300', Linerart: 'Nadelfilzliner warmhärtend' }), q(2, { Nennweite: 'DN 300', Profil: 'Eiprofil' }), q(3, { Nennweite: 'DN 300', Wanddicke: '4 mm' }), q(4, { Nennweite: 'DN 300', Wanddicke: '6,0 mm' }), q(5, { Nennweite: 'DN 600/900', Profil: 'Eiprofil' }), q(6, { Nennweite: 'DN 600' })];
    expect(b1.map((x) => waehle(x, quellen).gewaehlt?.id)).toEqual([4, 5]);
    expect(waehle(b1[0]!, quellen.slice(0, 3)).gewaehlt).toBeNull();
    // „keine Vorgabe“ schränkt die Auswahl nicht ein
    expect(k({ liner_art: 'keine Vorgabe' }).bedarf.find((x) => x.leistung.id === 'liner')!.merkmale).not.toHaveProperty('Linerart');
  });
});

describe('Haltungsliste', () => {
  it('liest Verfahren, Profil und Stückzahlen', () => {
    const l = leseHaltungsliste(b('Von;Bis;Länge;Verfahren;Profil;Schadensbild;Kurzliner;Davon stillgelegt\nA;B;10;Schlauchlining;Ei;Risse;0;1\nB;C;10;Kurzliner;Kreis;;2;\nC;D;10;offene Bauweise;;;;\nD;E;10;;;;;'));
    expect(l.map((x) => [x.verfahren, x.profil, x.schaden, x.kurzliner, x.stillgelegt])).toEqual([['Schlauchliner', 'Eiprofil', 'Risse', '0', '1'], ['Reparatur', 'Kreisprofil', undefined, '2', undefined], [undefined, undefined, undefined, undefined, undefined], [undefined, undefined, undefined, undefined, undefined]]);
    expect(() => leseHaltungsliste(b('Von;Bis;Länge;Verfahren\nA;B;10;Berstlining XY\nA;B;10;Zauber'))).toThrow('Zauber');
  });
  const zeile = { von: 'S1', bis: 'S2', laenge: '45.5', dn: '250' };
  it('liest CSV in UTF-8 und Windows-Kodierung', () => {
    const t = 'Kanalart;Von;Bis;Länge (m);DN;Tiefe Anfang;Anschlüsse\r\nSW;S1;S2;45,50;DN 250;2,4;3\r\n;;;;;;\r\nSumme;;;45,50;;;\r\n';
    const soll = [{ ...HALTUNG_LEER, ...zeile, kanal: 'Schmutzwasser', tiefeAnfang: '2.4', anschluesse: '3' }];
    expect(leseHaltungsliste(b(`\uFEFF${t}`))).toEqual(soll);
    expect(leseHaltungsliste(new Uint8Array(Buffer.from(t, 'latin1')))).toEqual(soll);
  });
  it('liest Excel', () => {
    const x = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="T" sheetId="1" r:id="rId7"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="x" Target="worksheets/blatt.xml"/></Relationships>'),
      'xl/sharedStrings.xml': strToU8('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Von</t></si><si><r><t>Bi</t></r><r><t>s</t></r></si><si><t>Länge</t></si><si><t>DN</t></si></sst>'),
      'xl/worksheets/blatt.xml': strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>1</v></c><c r="D2" t="s"><v>2</v></c><c r="E2" t="s"><v>3</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>S1</t></is></c><c r="B3" t="inlineStr"><is><t>S2</t></is></c><c r="D3"><v>45.499999999999996</v></c><c r="E3"><v>250</v></c></row></sheetData></worksheet>'),
    }) as Uint8Array<ArrayBuffer>;
    expect(leseHaltungsliste(x)).toEqual([{ ...HALTUNG_LEER, ...zeile }]);
  });
  it.each([['Von;Bis;Länge\nS1;S2;45.5', 'Zeile 2, Länge'], ['Von;Bis;Länge\nS1;S2;-3', 'größer als 0'], ['Von;Bis\nS1;S2', 'Kopfzeile'], ['Von;Bis;Länge\n', 'keine Haltungen'], ['Von;Bis;Länge;DN\nS1;S2;4;12', 'Nennweite']])('meldet Fehler: %j', (t, f) => expect(() => leseHaltungsliste(b(t))).toThrow(f));
});

describe('Plan', () => {
  it('misst über den Maßstab, verbindet Schächte und zählt Anschlüsse', () => {
    // 100 Bildpunkte = 50 m
    let p: Plan = { ...PLAN_LEER, massstab: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, meter: '50' } }, name: string | null = null;
    for (const q of [{ x: 0, y: 0 }, { x: 60, y: 80 }, { x: 160, y: 80 }]) ({ plan: p, name } = setzeSchacht(p, q, name, 5));
    expect([streckenlaenge(p, 0), streckenlaenge(p, 1)]).toEqual(['50', '50']);
    // In der Nähe eines Schachtes entsteht kein neuer; dieselbe Verbindung nicht doppelt.
    expect(setzeSchacht(p, { x: 61, y: 81 }, 'S1', 5).plan.schaechte).toHaveLength(3);
    expect(setzeSchacht(p, { x: 61, y: 81 }, 'S1', 5).plan.strecken).toHaveLength(2);
    p = setzeAnschluss(setzeAnschluss(p, { x: 120, y: 100 }), { x: 20, y: 40 });
    const l = planAlsHaltungen(p, [h({ id: 'alt', von: 'S1', bis: 'S2', laenge: '1' })], () => 'neu');
    expect(l.map((x) => [x.id, x.von, x.bis, x.laenge, x.dn, x.anschluesse])).toEqual([['alt', 'S1', 'S2', '50', '250', '1'], ['neu', 'S2', 'S3', '50', '', '1']]);
  });
});

const sqlite3 = await sqlite3InitModule();
describe('LV-Entwurf', () => {
  let d: ProjektDienst, id: number;
  const lade = async (lv: BLv) => { const x = b(gaebXml(lv, '86')), v = await d.pruefeImport('x', x, null); return d.speichere('x', x, v.vorschlag, null); };
  const pos = (p: ProjektDetail, k: string): LvPosition => p.stand.lv!.titel.flatMap((t) => t.positionen).find((x) => x.id === k)!;
  const setze = (p: ProjektDetail, k: string, n: Partial<LvPosition>) => d.speichereStand(id, { lv: { ...p.stand.lv!, titel: p.stand.lv!.titel.map((t) => ({ ...t, positionen: t.positionen.map((x) => (x.id === k ? { ...x, ...n } : x)) })) } });
  beforeEach(async () => { d = new ProjektDienst(sqlite3, speicherAblage(sqlite3)); await d.starte(); for (const lv of BEISPIEL_PROJEKTE) await lade(lv); id = d.legeBeispielAn(); });

  it('übernimmt passende Quellpositionen mit Herkunft und Grund', () => {
    const p = pos(d.erzeugeLv(id), 'rohr|DN 250|Steinzeug');
    expect(p).toMatchObject({ kurztext: 'Rohr Steinzeug DN 250 verlegen', menge: '173.5', neu: false });
    expect(p.herkunft).toMatchObject({ projekt: 'Beispielprojekt C (erfunden)', oz: '01.03.0010', preisstand: '2025-10' });
    expect(p.grund).toContain('Haltungsliste');
    expect(p.hinweise.join()).toContain('2 gleich lautende Positionen');
  });
  it('nutzt nach dem Zusammenfassen den Median aller Projekte', () => {
    const ids = d.suche({ text: 'Rohr Steinzeug', bereich: '', nennweite: '', einheit: '', ab: 0 }).funde.map((f) => f.id);
    d.fasseZusammen(ids, 'Rohr');
    const p = pos(d.erzeugeLv(id), 'rohr|DN 250|Steinzeug');
    expect([p.ep, p.preisgrund]).toEqual(['118.35', 'Median aus 3 Projekten, nicht hochgerechnet.']);
    expect(p.hinweise.join()).not.toContain('gleich lautende');
  });
  it('ohne Quelle: neuer Text und angenommener Preis, beides markiert; mit Marktpreis keine Annahme', () => {
    const p = d.erzeugeLv(id), alle = p.stand.lv!.titel.flatMap((t) => t.positionen);
    for (const x of alle) expect(x, x.id).toMatchObject(x.herkunft ? { neu: false, preisgrund: expect.stringContaining('Median') } : { neu: true, textGeprueft: false, preisAnnahme: true, preisgrund: expect.stringContaining('Angenommen') });
    expect(alle.filter((x) => x.herkunft && x.preisAnnahme)).toEqual([]);
    expect(schaetze(p.stand.lv!.titel)).toMatchObject({ angenommen: 22, ohnePreis: 0 });
    // Staffeln: DN 300 → bis DN 300; Tiefe 3,75 m → bis 5,00 m
    expect([pos(p, 'rohr|DN 300|Steinzeug').ep, pos(p, 'aushub|über 3,50 bis 5,00 m').ep]).toEqual(['125', '42']);
  });
  it('geänderte Preisannahme wirkt nach Neuberechnung, eigene Preise bleiben', () => {
    let p = d.erzeugeLv(id);
    p = setze(p, 'dicht', { ep: '7', hand: ['ep'], preisAnnahme: false });
    d.aendereRegelwert('preis:tv', '8,50', true); d.aendereRegelwert('preis:dicht', '9', true);
    expect(d.projekt(id).veraltet).toBe(true);
    p = d.erzeugeLv(id);
    expect([pos(p, 'tv').ep, pos(p, 'tv').preisAnnahme, pos(p, 'dicht').ep, pos(p, 'dicht').preisAnnahme]).toEqual(['8.5', true, '7', undefined]);
    expect(() => d.aendereRegelwert('preis:tv', '0', false)).toThrow('größer als 0');
  });
  it('bewusst geleerter Preis bleibt eine Lücke', () => {
    setze(d.erzeugeLv(id), 'tv', { ep: null, hand: ['ep'], preisAnnahme: false });
    expect(pos(d.erzeugeLv(id), 'tv').ep).toBeNull();
  });
  it('eigene Schätzung im Quell-LV geht der hinterlegten Annahme vor, bleibt aber Annahme', async () => {
    const x = b(gaebXml({ ...BEISPIEL_PROJEKTE[0]!, titel: [{ nr: '01', name: 'Prüfungen', pos: [{ nr: '0010', kurz: 'Dichtheitsprüfung', einheit: 'm', menge: 1000, ep: 333 }] }] }, '86'));
    const v = await d.pruefeImport('y', x, null);
    await d.speichere('y', x, { ...v.vorschlag, projekt: 'Schätzung', preisart: 'schaetzung' }, null);
    expect(pos(d.erzeugeLv(id), 'dicht')).toMatchObject({ ep: '3.33', preisAnnahme: true, preisgrund: expect.stringContaining('eigene Schätzung') });
  });
  it('unbekannte Nennweite: mittlere Stufe mit Hinweis', () => {
    d.speichereStand(id, { haltungen: [h({ dn: '' })] });
    const p = d.erzeugeLv(id).stand.lv!.titel.flatMap((t) => t.positionen).find((x) => x.leistung === 'rohr')!;
    if (!p.herkunft) expect(p.preisgrund).toContain('Nennweite unbekannt');
    expect(p.ep).not.toBeNull();
  });
  it('neue Positionen erhalten einen Langtext aus der Vorlage, ungeprüft', () => {
    const p = d.erzeugeLv(id), neu = p.stand.lv!.titel.flatMap((t) => t.positionen).filter((x) => x.neu);
    expect(neu).toHaveLength(22);
    for (const x of neu) { expect(x.langtext.length, x.id).toBeGreaterThan(60); expect(x.langtext).not.toMatch(/[{}]|undefined|null/); expect(x.textGeprueft).toBe(false); }
    expect(pos(p, 'rohr|DN 300|Steinzeug').langtext).toContain('Nennweite: DN 300.\nWerkstoff: Steinzeug.\n');
    expect(pos(p, 'wasser_ein').langtext).toContain('2,6 m unter Gelände.\nAbleitung des geförderten Wassers: Regenwasserkanal.');
  });
  it('unbekannte Angaben: die Zeile entfällt, statt etwas zu raten', () => {
    d.speichereStand(id, { antworten: { ...d.projekt(id).stand.antworten, grundwasserstand: '1.5', wassereinleitung: null } });
    expect(pos(d.erzeugeLv(id), 'wasser_ein').langtext).not.toContain('Ableitung');
  });
  it('eigener Text und Bestätigung überstehen die Neuberechnung, geänderte Angaben verlangen neue Prüfung', () => {
    let p = setze(d.erzeugeLv(id), 'dicht', { langtext: 'Eigener Text', hand: ['text'], textGeprueft: true });
    p = setze(p, 'wasser_ein', { textGeprueft: true });
    p = setze(p, 'tv', { langtext: '', kurztext: 'Eigener Kurztext', hand: ['text'], textGeprueft: true });
    p = d.erzeugeLv(id);
    expect(pos(p, 'dicht')).toMatchObject({ langtext: 'Eigener Text', textGeprueft: true });
    expect(pos(p, 'wasser_ein').textGeprueft).toBe(true);
    expect(pos(p, 'tv')).toMatchObject({ kurztext: 'Eigener Kurztext', langtext: expect.stringContaining('Kamera'), textGeprueft: false });
    d.speichereStand(id, { antworten: { ...p.stand.antworten, wassereinleitung: 'Gewässer' } });
    expect(pos(d.erzeugeLv(id), 'wasser_ein')).toMatchObject({ langtext: expect.stringContaining('Gewässer'), textGeprueft: false });
  });
  it('ein LV ohne automatische Langtexte gilt als veraltet', () => {
    const { langtexte: _, ...grundlage } = d.erzeugeLv(id).stand.lv!.grundlage;
    expect(d.speichereStand(id, { lv: { ...d.projekt(id).stand.lv!, grundlage } }).veraltet).toBe(true);
  });
  it('jede Leistung hat eine Langtextvorlage ohne Preis und Norm, Fehler werden gemeldet', () => {
    const v = leseLangtexte(langtextText, r.leistungen, r.fragen);
    expect(r.leistungen.filter((l) => !v.has(l.id)).map((l) => l.id)).toEqual([]);
    for (const [k, t] of v) expect(t, k).not.toMatch(/€|EUR|\b(DIN|EN|ISO|DWA|ZTV|VOB)\b/);
    expect(() => leseLangtexte('texte: {rohr: "{Farbe}"}', r.leistungen, r.fragen)).toThrow('Platzhalter „Farbe“');
    expect(() => leseLangtexte('texte: {xy: a}', r.leistungen, r.fragen)).toThrow('gibt es nicht');
  });
  describe('Langtextvorlagen', () => {
    const vorlage = (l: string) => d.langtextvorlagen().find((x) => x.leistung === l)!;
    it('eine Freigabe gilt sofort im vorhandenen LV, in neuen LVs und nach Rückgängig', () => {
      let p = setze(d.erzeugeLv(id), 'tv', { menge: '5', hand: ['menge'] });
      p = d.gibVorlageFrei(id, 'dicht');
      expect([pos(p, 'dicht').textGeprueft, pos(p, 'tv').textGeprueft, vorlage('dicht').geprueft, vorlage('tv').geprueft, p.veraltet]).toEqual([true, false, true, false, false]);
      expect(pos(d.macheRueckgaengig(id), 'dicht').textGeprueft).toBe(true);
      expect(pos(d.erzeugeLv(d.legeBeispielAn()), 'dicht').textGeprueft).toBe(true);
    });
    it('jede Vorlage hat einen eindeutigen Namen', () => { const n = d.langtextvorlagen().map((x) => x.name); expect(n).toContain('Pflaster wiederherstellen, ganze Fahrbahn'); expect(new Set(n).size).toBe(n.length); });
    it('eine Vorlage gilt für alle Nennweiten und Tiefen, von Hand geänderte Texte bleiben ungeprüft', () => {
      setze(d.erzeugeLv(id), 'tv', { kurztext: 'Eigener', hand: ['text'] });
      d.aendereLangtextvorlage('rohr', vorlage('rohr').text, true); d.aendereLangtextvorlage('tv', vorlage('tv').text, true);
      const p = d.projekt(id);
      expect([pos(p, 'rohr|DN 300|Steinzeug').textGeprueft, pos(p, 'tv').textGeprueft]).toEqual([true, false]);
      expect(() => d.gibVorlageFrei(id, 'tv')).toThrow('nicht mehr der Vorlage');
    });
    it('eigene Fassung wirkt nach Neuberechnung und verlangt neue Freigabe', () => {
      d.erzeugeLv(id); d.gibVorlageFrei(id, 'dicht');
      d.aendereLangtextvorlage('dicht', 'Prüfung nach Vorgabe.\r\nBoden: {boden}.\nEntfällt: {fahrbahnbreite}.', false);
      expect(vorlage('dicht')).toMatchObject({ geprueft: false });
      expect(d.projekt(id).veraltet).toBe(true);
      expect(() => d.gibVorlageFrei(id, 'dicht')).toThrow('nicht mehr der Vorlage');
      const p = d.erzeugeLv(id);
      expect([p.veraltet, pos(p, 'dicht').textGeprueft, pos(p, 'dicht').langtext]).toEqual([false, false, 'Prüfung nach Vorgabe.\nBoden: teilweise.']);
      d.aendereLangtextvorlage('dicht', '', false);
      expect(vorlage('dicht').text).toBe(vorlage('dicht').vorgabe);
    });
    it('lehnt unbekannte Platzhalter ab und behält die alte Fassung', () => {
      expect(() => d.aendereLangtextvorlage('dicht', 'x {Farbe}', true)).toThrow('Platzhalter „Farbe“');
      expect(() => d.aendereLangtextvorlage('dicht', 'x {Nennweite', true)).toThrow('Klammer');
      expect(vorlage('dicht')).toMatchObject({ geprueft: false, text: vorlage('dicht').vorgabe });
    });
  });
  it('kombiniertes LV übernimmt Sanierungspositionen aus einem Quell-LV', async () => {
    await lade(BEISPIEL_LV);
    const p = d.erzeugeLv(d.legeBeispielAn(true)), los = 'Los Sanierung|';
    expect(['san_reinigen|DN 300', 'liner|DN 300', 'liner_oeffnen'].map((i) => pos(p, los + i).kurztext)).toEqual(['Kanal reinigen DN 300', 'Schlauchliner DN 300 einbauen', 'Anschluss öffnen DN 150']);
    const ei = pos(p, `${los}liner|DN 600|Eiprofil`);
    expect([ei.neu, ei.kurztext, ei.preisgrund.includes('nur nach der Breite')]).toEqual([true, 'Schlauchliner liefern und einbauen, DN 600, Eiprofil, GFK-Schlauchliner UV', true]);
    expect(p.stand.lv!.titel.flatMap((t) => t.positionen).every((x) => x.langtext && x.ep && x.menge)).toBe(true);
  });
  it('neue Regelwerte einer späteren Fassung machen ein vorhandenes LV nicht veraltet', () => {
    const p = d.erzeugeLv(id), g = structuredClone(p.stand.lv!.grundlage);
    delete g.werte.sanierleistung; delete g.preisannahmen!['preis:san_doku'];
    expect(d.speichereStand(id, { lv: { ...p.stand.lv!, grundlage: g } }).veraltet).toBe(false);
    d.aendereRegelwert('tagesleistung', '9', false);
    expect(d.projekt(id).veraltet).toBe(true);
  });
  it('jede Leistung hat eine Preisannahme', () => {
    const da = new Set(d.preisannahmen().map((x) => x.name.split(':')[1]));
    expect(r.leistungen.filter((l) => !da.has(l.id)).map((l) => l.id)).toEqual([]);
  });
  it('widersprechende Nennweite, Tiefe oder Verbauart nur als Alternative', () => {
    const p = d.erzeugeLv(id);
    expect(pos(p, 'rohr|DN 300|Steinzeug')).toMatchObject({ neu: true, alternativen: [{ name: 'Rohr Steinzeug DN 250 verlegen', hinweis: 'Nennweite DN 250 statt DN 300' }] });
    expect(pos(p, 'aushub|über 3,50 bis 5,00 m')).toMatchObject({ neu: true, alternativen: [{ hinweis: 'Tiefe über 1,75 bis 3,50 m' }] });
    expect(pos(p, 'verbau').alternativen[0]!.hinweis).toContain('Gleitschienenverbau statt Verbauplatten');
  });
  it('Alternative wählen, die alte bleibt als Alternative', () => {
    const p = pos(d.erzeugeLv(id), 'verbau'), n = pos(d.waehleQuelle(id, 'verbau', p.alternativen[0]!.id), 'verbau');
    expect([n.kurztext, n.menge, n.hand]).toEqual(['Verbau, Gleitschienen', '1135.7', ['quelle']]);
    expect(n.alternativen.map((a) => a.name)).toContain('Verbau, Verbauplatten');
    expect(pos(d.erzeugeLv(id), 'verbau').kurztext).toBe('Verbau, Gleitschienen');
  });
  it('Neuberechnung erhält Handänderungen, eigene und gelöschte Positionen', () => {
    let p = d.erzeugeLv(id);
    p = setze(p, 'be', { ep: '999', hand: ['ep'] });
    p = d.ergaenze(id, '|Verbau', null);
    const lv = p.stand.lv!;
    d.speichereStand(id, { lv: { ...lv, geloescht: ['tv'], titel: lv.titel.map((t) => ({ ...t, positionen: t.positionen.filter((x) => x.id !== 'tv') })) } });
    p = d.speichereStand(id, { haltungen: [...BEISPIEL_STAND.haltungen, h({ id: 'n', von: 'S6', bis: 'S7' })] });
    expect(p.veraltet).toBe(true);
    // Der Rechenweg gehört bis zur Neuberechnung zum alten Stand.
    expect(d.nachweis(id, 'dicht')).toHaveLength(5);
    p = d.erzeugeLv(id);
    expect(p.veraltet).toBe(false);
    expect([pos(p, 'be').ep, pos(p, 'dicht').menge, pos(p, 'tv')]).toEqual(['999', '210', undefined]);
    expect(p.stand.lv!.titel.find((t) => t.name === 'Verbau')!.positionen.at(-1)!.leistung).toBeNull();
    expect(d.nachweis(id, 'dicht')).toHaveLength(6);
  });
  it('entfallene Handänderungen werden gemeldet', () => {
    setze(d.erzeugeLv(id), 'umleitung', {}); setze(d.projekt(id), 'verkehr', { ep: '1', hand: ['ep'] });
    d.speichereStand(id, { antworten: { ...BEISPIEL_STAND.antworten, sperrung: 'keine Sperrung' } });
    expect(d.erzeugeLv(id).stand.lv!.offen.some((o) => o.text.includes('von Hand geändert und ist nach den neuen Angaben entfallen'))).toBe(true);
  });
  it('Rückgängig stellt den vorigen Stand wieder her', () => {
    const vor = d.erzeugeLv(id).stand;
    setze(d.projekt(id), 'be', { ep: '1' });
    expect(d.macheRueckgaengig(id).stand).toEqual(vor);
    expect(d.macheRueckgaengig(id).stand.lv).toBeNull();
    expect(d.projekt(id).rueckgaengig).toBe(false);
  });
  it('Quell-LV gelöscht: Entwurf und Herkunftsangabe bleiben', () => {
    const p = pos(d.erzeugeLv(id), 'be');
    for (const l of d.listeLvs()) d.loesche(l.id);
    expect(pos(d.projekt(id), 'be')).toEqual(p);
  });
  it('Summe zählt nur Positionen mit Menge und Preis', () => {
    const p = (n: Partial<LvPosition>) => ({ ...pos(d.projekt(id), 'be'), ...n });
    d.erzeugeLv(id);
    expect(schaetze([{ id: '', los: '', name: '', positionen: [p({ menge: '3', ep: '1.115' }), p({ menge: null }), p({ ep: null, neu: true })] }])).toEqual({ summe: '3.35', ohnePreis: 1, ohneMenge: 1, neueTexte: 1, angenommen: 0, summeAngenommen: '0.00' });
  });
  it('nummeriert mit und ohne Lose', () => {
    const t = (los: string) => ({ id: los, los, name: '', positionen: [pos(d.erzeugeLv(id), 'be')] });
    expect(nummeriere([t('')])[0]!.positionen[0]!.oz).toBe('01.0010');
    expect(nummeriere([t('A'), t('B')]).map((x) => x.positionen[0]!.oz)).toEqual(['01.01.0010', '02.01.0010']);
  });
  it('Regelwert ändern wirkt auf die Mengen, leeren stellt die Vorgabe her', () => {
    d.aendereRegelwert('arbeitsraum', '0,50', true);
    // Breite 1,50 statt 1,20: 437,25 × 1,5 / 1,2 = 546,5625; je Haltung gerundet 99,00 + 126,26 + 122,55 + 198,75
    expect(pos(d.erzeugeLv(id), 'aushub|über 1,75 bis 3,50 m').menge).toBe('546.56');
    expect(() => d.aendereRegelwert('arbeitsraum', '0.5', false)).toThrow('keine gültige Zahl');
    expect(() => d.aendereRegelwert('tiefenstufen', '3; 2', false)).toThrow('aufsteigende');
    d.aendereRegelwert('arbeitsraum', '', false);
    expect(d.projekt(id).veraltet).toBe(true);
    expect(d.regelwerte()[0]).toMatchObject({ wert: '0,35', geprueft: false });
  });
  it('Vorlage überträgt Antworten ohne Ort und Haltungen', () => {
    d.speichereVorlage(id, 'Standard');
    const s = d.projekt(d.legeProjektAn('Neu', d.vorlagen()[0]!.id)).stand;
    expect([s.antworten.boden, s.antworten.ort, s.haltungen.length]).toEqual(['teilweise', undefined, 0]);
  });
  it('neuer Plan verwirft alte Eintragungen, auch beim Rückgängigmachen', () => {
    d.speichereStand(id, { plan: { ...PLAN_LEER, seite: 3 } }); d.speichereStand(id, { haltungen: [] });
    expect(d.speicherePlan(id, 'p.pdf', b('x')).stand.plan).toEqual(PLAN_LEER);
    expect(d.macheRueckgaengig(id).stand.plan).toEqual(PLAN_LEER);
  });
  it('ohne Haltungen gibt es kein LV', () => expect(() => d.erzeugeLv(d.legeProjektAn('leer'))).toThrow('mindestens eine Haltung'));
  it('Sicherung enthält die Maßnahmen', async () => {
    const vor = d.erzeugeLv(id), s = await d.sichere('geheim-geheim-1');
    d.loescheProjekt(id);
    await d.stelleWiederHer(s, 'geheim-geheim-1');
    expect(d.projekt(id).stand).toEqual(vor.stand);
  });
  it('Datenbank der vorigen Fassung wird ergänzt', async () => {
    const a = speicherAblage(sqlite3), alt = new sqlite3.oo1.DB(':memory:');
    for (const m of MIGRATIONEN.slice(0, 3)) alt.exec(m);
    alt.exec('PRAGMA user_version = 3');
    await a.ersetze(sqlite3.capi.sqlite3_js_db_export(alt) as Uint8Array<ArrayBuffer>);
    const n = new ProjektDienst(sqlite3, a); await n.starte();
    expect(n.projektListe()).toEqual([]);
  });
});
