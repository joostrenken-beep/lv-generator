import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { strFromU8, unzipSync } from 'fflate';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BEISPIEL_PROJEKTE, gaebXml } from '../../src/beispiel/generator.ts';
import { BEISPIEL_STAND } from '../../src/beispiel/projekt.ts';
import { allePositionen, type AusschreibungsLv, baueAusschreibung, bereinige, nummeriereFelder } from '../../src/kern/ausgabe/modell.ts';
import { schreibePdf } from '../../src/kern/ausgabe/pdf.ts';
import { schreibeWord } from '../../src/kern/ausgabe/word.ts';
import { langtextXml, pruefeRuecklesen, schreibeX83 } from '../../src/kern/ausgabe/x83.ts';
import { importiereGaeb } from '../../src/kern/gaeb/importer.ts';
import { pruefeGegenSchema } from '../../src/kern/gaeb/schema.ts';
import { leseText } from '../../src/kern/gaeb/text.ts';
import { leseXml } from '../../src/kern/gaeb/xmlbaum.ts';
import { type LvPosition, nummeriere, schaetze, type Stand } from '../../src/kern/lv/stand.ts';
import { flach } from '../../src/kern/typen.ts';
import { Dez, menge } from '../../src/kern/zahl.ts';
import { leseSeiten, oeffnePdf } from '../../src/pdf/lesen.ts';
import { AusgabeDienst } from '../../src/speicher/ausgabe.ts';
import { speicherAblage } from '../../src/speicher/dienst.ts';

const b = (s: string) => new TextEncoder().encode(s);
const VORBEMERKUNG = 'Erster Absatz & <Sonderzeichen> "Zitat".\n\nZweiter Absatz\nmit Zeilenumbruch';
let d: AusgabeDienst, id: number;

const alle = (s: Stand) => s.lv!.titel.flatMap((t) => t.positionen);
const aendere = (f: (p: LvPosition, i: number) => Partial<LvPosition>) => {
  const lv = d.projekt(id).stand.lv!;
  let i = 0;
  d.speichereStand(id, { lv: { ...lv, titel: lv.titel.map((t) => ({ ...t, positionen: t.positionen.map((p) => ({ ...p, ...f(p, i++) })) })) } });
};
const alleGeprueft = () => aendere(() => ({ textGeprueft: true }));
const sperren = () => d.pruefeAusgabe(id).filter((x) => x.art === 'sperre').map((x) => x.text);
const warnungen = () => d.pruefeAusgabe(id).filter((x) => x.art === 'warnung').map((x) => x.text);
const pdfText = async (x: Uint8Array) => {
  const doc = await oeffnePdf(x), info = JSON.stringify(await doc.getMetadata());
  return { text: (await leseSeiten(doc)).map((s) => s.stuecke.map((y) => y.text).join(' ')).join('\n'), info, seiten: doc.numPages };
};
const entpackt = (x: Uint8Array) => Object.entries(unzipSync(x)).map(([n, y]) => `${n}\n${strFromU8(y)}`).join('\n');

beforeEach(async () => {
  const sqlite3 = await sqlite3InitModule();
  d = new AusgabeDienst(sqlite3, speicherAblage(sqlite3));
  await d.starte();
  for (const [i, p] of BEISPIEL_PROJEKTE.entries()) {
    const x = b(gaebXml(p, '86')), v = await d.pruefeImport(`${i}.x86`, x, null);
    await d.speichere(`${i}.x86`, x, { ...v.vorschlag, preisart: 'auftrag' }, null);
  }
  id = d.legeBeispielAn();
  d.erzeugeLv(id);
  d.speichereStand(id, { ausgabe: { nummer: 'V-2026-01', auftraggeber: 'Stadtwerke Musterstadt (erfunden)', strasse: 'Beispielweg 1', plz: '00000', sitz: 'Musterstadt', vorbemerkungen: VORBEMERKUNG, ust: '19' } });
});

describe('X83', () => {
  it('ist verlustfrei wieder einlesbar: OZ, Texte, Mengen, Einheiten, Titel, Kopf', () => {
    alleGeprueft();
    const e = d.x83(id), dok = importiereGaeb('x.X83', e.bytes), s = d.projekt(id).stand;
    const soll = nummeriere(s.lv!.titel);
    expect(e.positionen).toBe(alle(s).length);
    expect([...flach(dok.gliederung)].map(({ position: p }) => [p.oz, p.kurztext, p.langtext, p.menge!.toString(), p.einheit, p.ep, p.gp]))
      .toEqual(soll.flatMap((t) => t.positionen.map(({ oz, p }) => [oz, p.kurztext, nummeriereFelder(bereinige(p.langtext)), new Dez(p.menge!).toString(), p.einheit, null, null])));
    expect(dok.gliederung.map((g) => [g.oz, g.bezeichnung])).toEqual(soll.map((t) => [t.oz, t.titel.name]));
    expect(dok).toMatchObject({ phase: '83', projektname: 'Beispiel Kanalbau (erfunden)', ort: 'Musterstadt, Beispielstraße', vorbemerkungen: [VORBEMERKUNG], bieter: '', summe: null });
    expect(dok.meldungen.filter((m) => m.schwere !== 'hinweis')).toEqual([]);
    expect(e.schema.status).toBe('kein-schema');
  });
  it('kombiniertes LV: Lose, Texte und Mengen kommen unverändert an, interne Angaben nicht', async () => {
    const { ausgabe } = d.projekt(id).stand;
    id = d.legeBeispielAn(true); d.erzeugeLv(id); d.speichereStand(id, { ausgabe }); alleGeprueft();
    expect(sperren()).toEqual([]);
    const e = d.x83(id), dok = importiereGaeb('x.X83', e.bytes), ps = [...flach(dok.gliederung)].map((x) => x.position), s = d.projekt(id).stand;
    expect(dok.gliederung.map((g) => [g.bezeichnung, g.istLos])).toEqual([['Los Offene Bauweise', true], ['Los Sanierung', true]]);
    expect(ps.map((p) => [p.kurztext, p.langtext, p.menge!.toString()])).toEqual(alle(s).map((p) => [p.kurztext, nummeriereFelder(bereinige(p.langtext)), new Dez(p.menge!).toString()]));
    const lv = baueAusschreibung('K', s, '2026-01-02'), texte = [strFromU8(e.bytes), entpackt(await schreibeWord(lv)), (await pdfText(await schreibePdf(lv))).text];
    for (const t of texte) { expect(t).toContain('Hutprofil'); expect(t).not.toMatch(/Längsrisse|Undichte Muffen|Gilt für die ganze Maßnahme|angenommen/); }
  });
  it.each([
    'Rohr liefern.\nFabrikat: [Bieterangabe a]\nEnde', 'Ohne Satzende\n[Bieterangabe a]', '[Bieterangabe a]', 'A [Bieterangabe a] und [Bieterangabe b] C.',
    'x\n\n[Bieterangabe a]\n\nNeuer Absatz', '[Bieterangabe a]\n[Bieterangabe b]', 'Größer < 5 & "x"\n\nZeile',
  ])('Langtext „%s“ bleibt gleich', (t) => {
    const g = leseText(leseXml(b(`<DetailTxt>${langtextXml(t)}</DetailTxt>`)));
    expect(g.text).toBe(t);
    expect(g.bieterangaben).toHaveLength(t.split('[Bieterangabe').length - 1);
    expect(g.bieterangaben.every((x) => x.antwort === '')).toBe(true);
  });
  it('schreibt Lose und mehr als 99 Positionen je Titel', () => {
    const s = d.projekt(id).stand, p = alle(s)[0]!, viele = Array.from({ length: 1001 }, (_, i) => ({ ...p, id: `p${i}`, kurztext: `Position ${i}` }));
    const lv = baueAusschreibung('Zwei Lose', { ...s, lv: { ...s.lv!, titel: [{ id: 'a', los: 'Los Schmutzwasser', name: 'A', positionen: viele }, { id: 'b', los: 'Los Regenwasser', name: 'B', positionen: [p] }] } }, '2026-01-02');
    const x = schreibeX83(lv), dok = importiereGaeb('x.x83', x);
    expect(pruefeRuecklesen(lv, x)).toEqual([]);
    expect(dok.gliederung.map((g) => [g.oz, g.bezeichnung, g.istLos])).toEqual([['01', 'Los Schmutzwasser', true], ['02', 'Los Regenwasser', true]]);
    expect(allePositionen(lv).at(-2)!.oz).toBe('01.01.10010');
  });
  it('hält die Feldgrenzen des GAEB-Schemas ein', () => {
    alleGeprueft();
    const s = d.projekt(id).stand, bau = (a: object, name = 'N') => new TextDecoder().decode(schreibeX83(baueAusschreibung(name, { ...s, ausgabe: { ...s.ausgabe!, ...a } }, '2026-01-02')));
    expect(bau({})).toContain('<OWN><Address><Name1>Stadtwerke Musterstadt (erfunden)</Name1><Street>Beispielweg 1</Street><PCode>00000</PCode><City>Musterstadt</City></Address></OWN>');
    expect(bau({ auftraggeber: 'Erfundener Zweckverband Abwasserbeseitigung Musterland Nord' })).toContain('<Name1>Erfundener Zweckverband</Name1><Name2>Abwasserbeseitigung Musterland Nord</Name2>');
    expect(bau({ plz: '' })).not.toContain('<OWN>');
    expect(bau({}, 'x'.repeat(100))).toContain(`<LblBoQ>${'x'.repeat(60)}</LblBoQ>`);
    expect(bau({}).match(/MarkLbl="[^"]*"/g)!.every((m) => /"\d+"/.test(m))).toBe(true);
    aendere((_, i) => (i === 0 ? { einheit: 'Stück' } : i === 1 ? { menge: '100000000' } : {}));
    expect(sperren().join()).toMatch(/mehr als vier Zeichen.*zu groß für GAEB/);
  });
  // Die Schemadateien gehören dem DIN und liegen nicht im Repository. Ordner über GAEB_XSD angeben.
  const xsd = process.env.GAEB_XSD ?? '';
  it.skipIf(!existsSync(xsd))('entspricht dem offiziellen Schema', () => {
    const schemata = readdirSync(xsd).map((name) => ({ name, inhalt: new Uint8Array(readFileSync(`${xsd}/${name}`)) }));
    d.speichereSchemata(schemata);
    alleGeprueft();
    const ok = { status: 'gueltig', fehler: [] };
    expect(d.x83(id).schema).toMatchObject(ok);
    const beispiel = id, { ausgabe } = d.projekt(id).stand;
    id = d.legeBeispielAn(true); d.erzeugeLv(id); d.speichereStand(id, { ausgabe }); alleGeprueft();
    expect(d.x83(id).schema).toMatchObject(ok);
    id = beispiel;
    const { lv } = d.projekt(id).stand, felder = 'A [Bieterangabe a] und [Bieterangabe b] C.\n\n[Bieterangabe z]';
    aendere((_, i) => ({ langtext: i % 3 ? felder : '', menge: '99999999.999', einheit: 'psch' }));
    d.speichereStand(id, { lv: { ...d.projekt(id).stand.lv!, titel: [...d.projekt(id).stand.lv!.titel.map((t) => ({ ...t, los: 'Los 1' })), ...lv!.titel.map((t) => ({ ...t, id: `z${t.id}`, los: 'Los 2' })), { id: 'leer', los: 'Los 2', name: 'Leer', positionen: [] }] }, ausgabe: { nummer: 'N'.repeat(20), auftraggeber: 'Wort '.repeat(30), strasse: 's'.repeat(40), plz: '1'.repeat(20), sitz: 'o'.repeat(40), vorbemerkungen: VORBEMERKUNG, ust: '19' }, antworten: { ...d.projekt(id).stand.antworten, ort: 'q'.repeat(90) } });
    expect(d.x83(id).schema).toMatchObject(ok);
    d.speichereStand(id, { ausgabe: { nummer: '', auftraggeber: '', strasse: '', plz: '', sitz: '', vorbemerkungen: '', ust: '19' } });
    expect(d.x83(id).schema).toMatchObject(ok);
    for (const version of ['3.2', '3.3', '3.4']) for (const phase of ['83', '84', '86'] as const) expect([version, phase, pruefeGegenSchema(b(gaebXml(BEISPIEL_PROJEKTE[0]!, phase, version)), phase, version, schemata)]).toMatchObject([version, phase, ok]);
  });
  it('das Zurücklesen bemerkt Abweichungen', () => {
    alleGeprueft();
    const { lv } = d.ausschreibung(id), x = new TextDecoder().decode(schreibeX83(lv));
    expect(pruefeRuecklesen(lv, b(x.replace('<Qty>437.250</Qty>', '<Qty>437.251</Qty>')))).toEqual(['Menge 04.0020']);
  });
});

describe('Ausschreibung enthält nichts Internes', () => {
  // Auffällige Werte in allen internen Feldern: Keiner davon darf in einer Datei stehen.
  const GEHEIM = ['98765', '43210', 'Kanarienvogel', 'Zeisig', 'angenommen', 'Annahme', 'Text prüfen', 'Marktpreis', 'Median', 'Beispielprojekt', 'Erfundene Tiefbau', 'TEST-'];
  let dateien: Record<string, string>;
  const pruefe = (t: string) => GEHEIM.filter((g) => t.replace(/[.\s]/g, '').toLowerCase().includes(g.replace(/\s/g, '').toLowerCase()));

  beforeAll(() => { dateien = {}; });
  beforeEach(async () => {
    if (Object.keys(dateien).length) return;
    aendere((_, i) => ({
      textGeprueft: true, ep: '98765.43', preisAnnahme: i % 2 === 0, preisgrund: 'Kanarienvogel', grund: 'Kanarienvogel', hinweise: ['Kanarienvogel'],
      herkunft: { id: 1, lv: 'Kanarienvogel', projekt: 'Kanarienvogel', oz: '43210', preisstand: '2024-01', ep: '43210.98' }, alternativen: [{ id: 2, name: 'Zeisig', lv: 'Zeisig', oz: '43210', preisstand: '', ep: '43210.98', hinweis: 'Zeisig' }],
      ...(i === 3 && { langtext: 'Rohr liefern.\nAngebotenes Fabrikat: [Bieterangabe a]' }),
    }));
    const { lv } = d.ausschreibung(id);
    const pdf = await schreibePdf(lv), t = await pdfText(pdf);
    dateien = { modell: JSON.stringify(lv), x83: new TextDecoder().decode(d.x83(id).bytes), word: entpackt(await schreibeWord(lv)), pdf: `${t.text}\n${t.info}`, pdfRoh: new TextDecoder('latin1').decode(pdf) };
  }, 30_000);

  it('der Test erkennt interne Werte überhaupt (Gegenprobe mit Excel)', () => {
    aendere(() => ({ ep: '98765.43', preisgrund: 'Kanarienvogel' }));
    expect(pruefe(entpackt(d.excel(id).bytes))).toEqual(expect.arrayContaining(['98765', 'Kanarienvogel']));
  });
  it.each(['modell', 'x83', 'word', 'pdf'])('%s', (n) => expect(pruefe(dateien[n]!)).toEqual([]));
  it('PDF auch in den Rohdaten', () => expect(['98765', 'Kanarienvogel', 'Zeisig'].filter((g) => dateien.pdfRoh!.includes(g))).toEqual([]));
  it('X83 hat keine Preisfelder', () => expect(dateien.x83).not.toMatch(/<(UP|IT|Total|Totals|CTR|UPComp\d|Markup|DiscountPcnt)[ >/]/));
  it('in Word und PDF stehen keine Geldbeträge', () => { for (const n of ['word', 'pdf']) expect(dateien[n]).not.toMatch(/\d\s*(€|EUR)/); });
  it('das Modell lässt sich an die Oberfläche übergeben', () => { alleGeprueft(); expect(structuredClone(d.ausschreibung(id))).toEqual(d.ausschreibung(id)); });
  it('das Modell hat nur die erlaubten Felder', () => {
    const felder = new Set<string>();
    JSON.parse(dateien.modell!, (k, v: unknown) => { if (k && !/^\d+$/.test(k)) felder.add(k); return v; });
    expect([...felder].sort()).toEqual(['auftraggeber', 'bezeichnung', 'datum', 'einheit', 'kurztext', 'langtext', 'lose', 'menge', 'name', 'nr', 'nummer', 'ort', 'oz', 'plz', 'positionen', 'sitz', 'strasse', 'titel', 'vorbemerkungen']);
  });
  it('Word und PDF stimmen in OZ, Texten und Mengen überein', () => {
    const ohne = (t: string) => t.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s/g, '');
    const w = ohne(dateien.word!), p = dateien.pdf!.replace(/\s/g, '');
    for (const x of allePositionen(JSON.parse(dateien.modell!) as AusschreibungsLv))
      for (const t of [x.oz, x.kurztext, menge(new Dez(x.menge))]) { expect(w, `Word ${x.oz}`).toContain(t.replace(/\s/g, '')); expect(p, `PDF ${x.oz}`).toContain(t.replace(/\s/g, '')); }
    expect(w).toContain('AngebotenesFabrikat:____'); expect(p).toContain('AngebotenesFabrikat:____');
    for (const t of [w, p]) expect(t).not.toContain('Bieterangabe');
  });
});

describe('Prüfung vor der Ausgabe', () => {
  it('sperrt ungeprüfte neue Texte und gibt danach frei', () => {
    expect(sperren()).toEqual(['Neuer Text ist noch nicht geprüft']);
    expect(() => d.x83(id)).toThrow('noch nicht ausgegeben');
    expect(() => d.ausschreibung(id)).toThrow('noch nicht ausgegeben');
    alleGeprueft();
    expect(sperren()).toEqual([]);
  });
  it.each([
    [{ menge: null }, 'Menge fehlt'], [{ menge: '0' }, 'nicht größer als 0'], [{ menge: '1.2345' }, 'drei Nachkommastellen'], [{ kurztext: ' ' }, 'Kurztext fehlt'], [{ einheit: '' }, 'Einheit fehlt'],
    [{ langtext: 'Wie bei Erfundene  Tiefbau GmbH.' }, 'Bietername'], [{ langtext: 'durch ERFUNDENE TIEFBAU ausgeführt' }, 'Bietername'], [{ kurztext: 'Siehe Beispielprojekt B (erfunden)' }, 'aus einem Quell-LV'],
    [{ langtext: 'Vergütung 12,50 € je m' }, 'Geldbetrag'], [{ langtext: 'pauschal 100 EUR' }, 'Geldbetrag'],
  ])('%j → %s', (n, soll) => {
    aendere((_, i) => ({ textGeprueft: true, ...(i === 0 && n) }));
    expect(sperren()).toEqual([expect.stringContaining(soll)]);
  });
  it.each(['Tiefbauarbeiten und Tiefbau', 'europäische Zulassung, 3 Eurocodes', 'EURO-Palette 1'])('schlägt bei „%s“ nicht an', (t) => {
    aendere((_, i) => ({ textGeprueft: true, ...(i === 0 && { langtext: t }) }));
    expect(sperren()).toEqual([]);
  });
  it('findet Bieternamen auch in Vorbemerkungen und Titeln', () => {
    alleGeprueft();
    const s = d.projekt(id).stand;
    d.speichereStand(id, { ausgabe: { ...s.ausgabe!, vorbemerkungen: 'Angebot der Erfundene Tiefbau GmbH' } });
    expect(d.pruefeAusgabe(id)[0]).toMatchObject({ art: 'sperre', oz: ['Vorbemerkungen'] });
  });
  it('warnt vor fremden Orten, fehlenden Angaben und veraltetem Stand', () => {
    d.speichereStand(id, { ausgabe: undefined, antworten: { ...BEISPIEL_STAND.antworten, ort: 'Neustadt' } });
    aendere((_, i) => (i === 0 ? { langtext: 'Lager in Musterstadt' } : i === 1 ? { langtext: '' } : {}));
    const w = warnungen().join('\n');
    for (const t of ['Ort „Musterstadt“', 'Vorbemerkungen', 'Auftraggeber', 'Langtext fehlt', 'nicht auf dem neuesten Stand']) expect(w).toContain(t);
  });
  it('ein leeres LV wird nicht ausgegeben', () => { const lv = d.projekt(id).stand.lv!; d.speichereStand(id, { lv: { ...lv, titel: [] } }); expect(sperren()).toEqual(['Das LV enthält keine Positionen.']); });
  it('bietet Vorbemerkungen der Quell-LVs an', () => expect(d.vorbemerkungen()[0]!.text).toContain('Trennsystem'));
});

describe('Excel, intern', () => {
  const blatt = (n: number) => strFromU8(unzipSync(d.excel(id).bytes)[`xl/worksheets/sheet${n}.xml`]!);
  const wertVon = (x: string, zelle: string) => new RegExp(`r="${zelle}"[^>]*>(?:<f>[^<]*</f>)?<v>([^<]*)<`).exec(x)?.[1];
  it('Schreibergebnisse lassen sich an die Oberfläche übergeben', () => { alleGeprueft(); expect(() => structuredClone([d.excel(id), d.x83(id), d.pruefeAusgabe(id)])).not.toThrow(); });
  it('ist auf jedem Blatt als intern gekennzeichnet und geht auch mit ungeprüften Texten', () => {
    const e = d.excel(id), teile = unzipSync(e.bytes), b = Object.keys(teile).filter((n) => n.includes('worksheets/'));
    expect(e.name).toMatch(/^INTERN_/);
    expect(b).toHaveLength(7);
    for (const n of b) { expect(strFromU8(teile[n]!)).toContain('INTERN, VERTRAULICH: enthält Preise'); expect(strFromU8(teile[n]!)).toContain('&amp;BINTERN'); }
  });
  it('Summen stimmen mit der App überein, Umsatzsteuer von Hand nachgerechnet', () => {
    const k = schaetze(d.projekt(id).stand.lv!.titel), x = blatt(1), n = 5 + d.projekt(id).stand.lv!.titel.length + 1;
    expect(k.summe).toBe('223720.82');
    // 223.720,82 × 0,19 = 42.506,9558 → 42.506,96; brutto 266.227,78
    expect(['', 2, 3].map((y) => new Dez(wertVon(x, `C${n + Number(y)}`)!).toFixed(2))).toEqual(['223720.82', '42506.96', '266227.78']);
    expect(new Dez(wertVon(x, `C${n + 5}`)!).toFixed(2)).toBe(k.summeAngenommen);
  });
  it('jeder Gesamtpreis und jede Summe ist eine Formel; Lücken bleiben leer', () => {
    aendere((_, i) => (i === 1 ? { ep: null, hand: ['ep'], preisAnnahme: false } : {}));
    const lv = blatt(2), n = alle(d.projekt(id).stand).length;
    expect(lv.match(/<f>IF\(COUNT/g)).toHaveLength(n);
    expect(lv.match(/<f>SUM\(/g)).toHaveLength(d.projekt(id).stand.lv!.titel.length);
    expect(lv).toContain('t="str"><f>IF(COUNT(C7,E7)=2'); expect(lv).toContain('Preis fehlt');
  });
  it('Text, der wie eine Formel aussieht, bleibt Text', () => { aendere((_, i) => (i === 0 ? { kurztext: '=1+1' } : {})); expect(blatt(2)).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1<'); });
});
