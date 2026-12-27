import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { strFromU8, unzipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import pruefungText from '../../regeln/pruefung.yaml?raw';
import { BEISPIEL_PROJEKTE, gaebXml } from '../../src/beispiel/generator.ts';
import { daten, normverweise, produktangaben, projektnummern, strassen } from '../../src/kern/ausgabe/fundstellen.ts';
import { befundSchluessel } from '../../src/kern/ausgabe/pruefung.ts';
import { lesePruefregeln } from '../../src/kern/ausgabe/pruefregeln.ts';
import { schreibePdf } from '../../src/kern/ausgabe/pdf.ts';
import { schreibeWord } from '../../src/kern/ausgabe/word.ts';
import { vergleiche } from '../../src/kern/copilot/bruecke.ts';
import { enttarne, Tarnung } from '../../src/kern/copilot/tarnung.ts';
import type { LvPosition } from '../../src/kern/lv/stand.ts';
import { leseSeiten, oeffnePdf } from '../../src/pdf/lesen.ts';
import { CopilotDienst } from '../../src/speicher/copilot.ts';
import { speicherAblage } from '../../src/speicher/dienst.ts';

let d: CopilotDienst, id: number;
const pos = () => d.projekt(id).stand.lv!.titel.flatMap((t) => t.positionen);
const aendere = (nr: number, n: Partial<LvPosition>) => { const lv = d.projekt(id).stand.lv!, ziel = pos()[nr]!.id; d.speichereStand(id, { lv: { ...lv, titel: lv.titel.map((t) => ({ ...t, positionen: t.positionen.map((p) => (p.id === ziel ? { ...p, ...n } : p)) })) } }); };
const befunde = () => d.pruefeAusgabe(id);
const texte = () => befunde().map((b) => b.text);
const antwort = (inhalt: object) => `Gerne!\n\`\`\`json\n${JSON.stringify({ kennung: d.copilotText(id)!.kennung, ...inhalt })}\n\`\`\``;

beforeEach(async () => {
  const s = await sqlite3InitModule();
  d = new CopilotDienst(s, speicherAblage(s));
  await d.starte();
  for (const [i, p] of BEISPIEL_PROJEKTE.entries()) {
    const x = new TextEncoder().encode(gaebXml(p, '86')), v = await d.pruefeImport(`${i}.x86`, x, null);
    await d.speichere(`${i}.x86`, x, { ...v.vorschlag, preisart: 'auftrag', ...(i === 0 && { bieter: 'Geheimbau Nord GmbH & Co. KG', ort: 'Altdorfhausen' }) }, null);
  }
  id = d.legeBeispielAn();
  d.erzeugeLv(id);
});

describe('Fundstellen', () => {
  it('Normverweise, ohne Wörter mit ähnlichem Anfang', () => {
    expect(normverweise('nach DIN EN 1610, DIN 18300:2019-09 und DWA-A 139 sowie ZTV E-StB 17')).toEqual(['DIN EN 1610', 'DIN 18300:2019-09', 'DWA-A 139', 'ZTV E-StB 17']);
    expect(normverweise('Rohr DN 300 einbauen, dinglich, VOB-gerecht')).not.toContain('DN 300');
  });
  it('Zeitangaben, aber keine Normstände und Maße', () => {
    expect(daten('Baubeginn 03.04.2019, fertig Mai 2020, Stand 2018. DIN 18300:2019-09, 2000 mm, DN 2000')).toEqual(['03.04.2019', 'Mai 2020', 'Stand 2018']);
  });
  it('alte Projektnummern', () => { expect(projektnummern('Projekt-Nr. 4711/18 und LV-Nummer: A-23')).toHaveLength(2); expect(projektnummern('Baunummerierung am Projekt')).toEqual([]); });
  it('Straßennamen, aber keine Gattungswörter', () => {
    const aus = lesePruefregeln(pruefungText, d.fragen()).keineStrassennamen;
    expect(strassen('In der Lindenstraße und Alte-Post-Straße, Fahrstraße und Baustraße sperren. Die Straße reinigen.', aus)).toEqual(['Lindenstraße', 'Alte-Post-Straße']);
  });
  it('Produktangaben, aber keine Bieterfelder', () => { expect(produktangaben('Fabrikat: Rohrfix 3000 oder gleichwertig', ['Fabrikat'])).toEqual(['Fabrikat: Rohrfix']); expect(produktangaben('Fabrikat: [Bieterangabe 1]', ['Fabrikat'])).toEqual([]); });
});

describe('Prüfbericht', () => {
  it('Regeldatei: Texte mit Komma ohne Anführungszeichen und falsche Antworten werden gemeldet', () => {
    expect(() => lesePruefregeln(pruefungText.replace('text: "Offene', 'text: Offene').replace('vor."}', 'vor.}'), d.fragen())).toThrow('Anführungszeichen');
    expect(() => lesePruefregeln(pruefungText.replace('antwort: nachts', 'antwort: abends'), d.fragen())).toThrow('abends');
  });
  it('meldet Reste aus Altprojekten, Produkte und Normen mit Fundstelle', () => {
    d.aenderePruefeinstellungen({ produkte: ['Dichtomax'] });
    aendere(0, { langtext: 'Baustelle in der Lindenstraße, Projekt-Nr. 4711, Beginn 03.04.2019. Dichtomax verwenden, Fabrikat Rohrfix. Nach DIN 99999.' });
    const oz = '01.0010';
    for (const t of ['Lindenstraße', 'Projekt-Nr. 4711', '03.04.2019', 'Dichtomax', 'Fabrikat Rohrfix', 'DIN 99999']) expect(befunde().find((b) => b.text.includes(t)), t).toMatchObject({ art: 'warnung', oz: [oz] });
  });
  it('Normen gelten erst nach Freigabe und werden als veraltet gemeldet', () => {
    aendere(0, { langtext: 'Nach DIN 99999.' });
    expect(texte()).toContain('Der Normverweis „DIN 99999“ ist noch nicht freigegeben');
    d.setzeNorm('DIN 99999', 'veraltet'); expect(texte()).toContain('Der Normverweis „DIN 99999“ ist als veraltet markiert');
    d.setzeNorm('DIN 99999', 'frei'); expect(texte().join()).not.toContain('DIN 99999');
    d.setzeNorm('DIN 99999', null); expect(texte()).toContain('Der Normverweis „DIN 99999“ ist noch nicht freigegeben');
  });
  it('gleicht Antworten und Positionen ab', () => {
    const s = d.projekt(id).stand, weg = pos()[2]!;
    expect(befunde().filter((b) => b.thema === 'Abgleich mit Ihren Antworten')).toEqual([]);
    d.speichereStand(id, { lv: { ...s.lv!, geloescht: [weg.id], titel: s.lv!.titel.map((t) => ({ ...t, positionen: t.positionen.filter((p) => p.id !== weg.id) })) } });
    expect(texte().some((t) => t.startsWith('Nach Ihren Angaben nötig, aber nicht im LV'))).toBe(true);
    d.ergaenze(id, d.projekt(id).stand.lv!.titel[0]!.id, null);
    expect(texte()).toContain('Von Hand ergänzt, ohne Bezug zu Ihren Antworten');
    d.speichereStand(id, { antworten: { ...s.antworten, grundwasser: 'nein', besonderheiten: ['Denkmalschutz'] } });
    expect(texte()).toContain('Nach den heutigen Angaben nicht mehr nötig');
    expect(texte().some((t) => t.startsWith('Angegeben ist „Denkmalschutz“'))).toBe(true);
  });
  it('meldet Widersprüche in Antworten und Haltungen', () => {
    const s = d.projekt(id).stand, h = s.haltungen;
    d.speichereStand(id, { antworten: { ...s.antworten, unterlagen: [], sperrung: 'keine Sperrung' }, haltungen: [...h, { ...h[0]!, id: 'doppelt', von: h[0]!.bis, bis: h[0]!.von, tiefeAnfang: '9' }] });
    const t = texte().join('\n');
    for (const x of ['keine Verkehrssperrung vorgesehen', 'mehrfach in der Haltungsliste', 'unterscheiden sich die Tiefen']) expect(t).toContain(x);
    expect(t).toContain('kein Baugrundgutachten');
  });
  it('unbekannte Antworten sind kein Widerspruch', () => { const s = d.projekt(id).stand; d.speichereStand(id, { antworten: { ...s.antworten, unterlagen: null } }); expect(texte().join()).not.toContain('Baugrundgutachten'); });
  it('Bedarfspositionen und fehlende Preise erscheinen, Bestätigung gilt nur für genau diesen Befund', () => {
    expect(befunde().some((b) => b.thema === 'Bewusst bestätigen' && b.text.includes('Bedarfsposition'))).toBe(true);
    aendere(0, { ep: null, preisAnnahme: false });
    const b = befunde().find((x) => x.text.startsWith('Preis fehlt'))!;
    d.speichereStand(id, { gesehen: [befundSchluessel(b)] });
    const blatt = () => strFromU8(unzipSync(d.excel(id).bytes)['xl/worksheets/sheet7.xml']!);
    expect(blatt()).toContain('bestätigt');
    aendere(1, { ep: null, preisAnnahme: false });
    expect(blatt()).not.toContain('bestätigt</t>');
  });
});

describe('Tarnung', () => {
  it('ersetzt Namen, Beträge und Kontaktdaten und stellt sie wieder her', () => {
    const t = new Tarnung([{ art: 'ORT', wert: 'Musterstadt' }, { art: 'PROJEKT', wert: 'Musterstadt Nord' }, { art: 'BIETER', wert: 'Tief & Rohr (Süd) GmbH' }], ['Baustraße']);
    const roh = 'In Musterstadt Nord und Musterstadts Zentrum baut Tief & Rohr (Süd) GmbH. Herr Dr. Ing Beispielmann, 0201 / 123 456, a.b@firma.example, 12.345,67 €, EUR 99, 45127 Essen am Wasser, Lindenstraße 5a, Rohrweg 3. Baustraße, DN 300, 2,50 m.';
    const aus = t.tarne(roh);
    for (const x of ['Musterstadt', 'Tief & Rohr', 'Beispielmann', '123', 'firma', '345', '99', '45127', 'Lindenstraße', 'Rohrweg']) expect(aus).not.toContain(x);
    for (const x of ['Baustraße', 'DN 300', '2,50 m', '[PROJEKT_1]', '[ORT_1]']) expect(aus).toContain(x);
    expect(enttarne(aus, t.ersetzt)).toBe(roh);
  });
  it('erkennt übliche Schreibweisen von Telefonnummern, aber keine Maße', () => {
    const t = new Tarnung([], []);
    for (const x of ['0201 / 123 456', '0201/123456', '(0201) 123456', '+49 201 123456', '+49 (0) 201 123-45', '0171-1234567']) expect(t.tarne(`Ruf ${x} an`), x).toMatch(/^Ruf \[KONTAKT_\d+\] an$/);
    for (const x of ['0,35 m', 'DN 300 / 400', '0 bis 100 mm', '2000 / 1000 mm']) expect(t.tarne(x)).toBe(x);
  });
  it('verwechselt vorhandene Platzhalter nicht mit neuen', () => { const t = new Tarnung([{ art: 'ORT', wert: 'Musterstadt' }], []); const x = '[ORT_1] und Musterstadt, [prüfen: Musterstadt]'; expect(t.tarne(x)).toBe('[ORT_1] und [ORT_2], [prüfen: [ORT_2]]'); expect(enttarne(t.tarne(x), t.ersetzt)).toBe(x); });
});

describe('Copilot-Brücke', () => {
  const GEHEIM = ['Geheimbau', 'Altdorfhausen', 'Kanzelmann', 'Lindenstraße', 'Zielstadt', 'Rohrweg', 'Stadtwerke Zielstadt', 'VG-7788', '98765', 'Sonderwort', 'geheim@amt.example', 'Schachtgeheim'];
  beforeEach(() => {
    d.aenderePruefeinstellungen({ begriffe: ['Sonderwort'] });
    const s = d.projekt(id).stand;
    d.benenneProjekt(id, 'Kanal Rohrweg Zielstadt');
    d.speichereStand(id, {
      antworten: { ...s.antworten, ort: 'Zielstadt, Rohrweg und Lindenstraße' }, haltungen: s.haltungen.map((h, i) => (i ? h : { ...h, von: 'Schachtgeheim' })),
      ausgabe: { nummer: 'VG-7788', auftraggeber: 'Stadtwerke Zielstadt', strasse: 'Rohrweg 4', plz: '12345', sitz: 'Zielstadt', ust: '19', vorbemerkungen: 'Die Geheimbau Nord hat in Altdorfhausen gebaut. Frau Kanzelmann, geheim@amt.example, Lindenstraße 9, Vergabe VG-7788. Kosten 98.765,43 €. Sonderwort.' },
    });
    aendere(0, { langtext: 'Geheimbau Nord GmbH & Co. KG richtet am Rohrweg in Zielstadt ein. Preis 98765 EUR. Sonderwort.', ep: '4711.13', menge: '8151.5', preisgrund: 'GRUND-X' });
  });
  it('kein Auftrag enthält Preise, Mengen, Namen oder Quellen', () => {
    for (const [a, p] of [['langtexte', pos().slice(0, 5).map((x) => x.id)], ['leistungen', []], ['vorbemerkungen', []]] as const) {
      const t = d.erstelleCopilotText(id, a, [...p]).text;
      for (const g of [...GEHEIM, '98.765', '4711', '8151', 'GRUND-X', ...pos().flatMap((x) => (x.herkunft ? [x.herkunft.lv, x.herkunft.projekt] : []))]) expect(t, `${a}: ${g}`).not.toContain(g);
      for (const x of pos()) if (x.ep && x.ep.length > 4) { expect(t).not.toContain(x.ep); expect(t).not.toContain(x.ep.replace('.', ',')); }
    }
  });
  it('Prüfen ändert nichts, erst die Bestätigung übernimmt genau einen Text', () => {
    const [a, c] = pos(), vorher = JSON.stringify(d.projekt(id).stand);
    d.erstelleCopilotText(id, 'langtexte', [a!.id, c!.id]);
    const e = d.pruefeCopilotAntwort(id, antwort({ texte: [{ nr: 'P1', langtext: '[BIETER_1] entfällt.\nBaustelle einrichten nach DIN 99999.' }, { nr: 'P2', langtext: 'Zweiter Text' }, { nr: 'P9', langtext: 'fremd' }] }));
    expect(JSON.stringify(d.projekt(id).stand)).toBe(vorher);
    expect(e.vorschlaege).toHaveLength(2);
    expect(e.vorschlaege[0]).toMatchObject({ vorher: a!.langtext, nachher: 'Geheimbau Nord GmbH & Co. KG entfällt.\nBaustelle einrichten nach DIN 99999.' });
    expect(e.vorschlaege[0]!.hinweise.join()).toContain('DIN 99999');
    expect(e.abgelehnt.join()).toContain('P9');
    d.uebernimmVorschlag(id, e.vorschlaege[1]!);
    expect(pos()[0]!.langtext).toBe(a!.langtext);
    expect(pos()[1]).toMatchObject({ langtext: 'Zweiter Text', kiText: true, neu: true, textGeprueft: false });
    expect(befunde().find((b) => b.text === 'Neuer Text ist noch nicht geprüft')!.oz).toContain('01.0020');
    d.erzeugeLv(id);
    expect(pos()[1]).toMatchObject({ langtext: 'Zweiter Text', kiText: true });
    expect(() => d.uebernimmVorschlag(id, e.vorschlaege[1]!)).toThrow('inzwischen geändert');
    d.macheRueckgaengig(id); d.macheRueckgaengig(id);
    expect(pos()[1]!.kiText).toBeFalsy();
  });
  it('neue Leistung ohne Menge und Preis, Vorbemerkungen mit Markierung', () => {
    d.erstelleCopilotText(id, 'leistungen');
    const n = pos().length, e = d.pruefeCopilotAntwort(id, antwort({ leistungen: [{ titel: 'T1', kurztext: 'Bauzaun', langtext: 'Bauzaun stellen', einheit: 'm', begruendung: 'Schutz' }, { titel: 'T99', kurztext: 'x' }] }));
    expect(e.vorschlaege).toHaveLength(1); expect(e.abgelehnt).toHaveLength(1);
    d.uebernimmVorschlag(id, e.vorschlaege[0]!);
    expect(pos()).toHaveLength(n + 1);
    expect(pos().find((p) => p.kurztext === 'Bauzaun')).toMatchObject({ menge: null, ep: null, kiText: true, textGeprueft: false, herkunft: null });
    d.erstelleCopilotText(id, 'vorbemerkungen');
    d.uebernimmVorschlag(id, d.pruefeCopilotAntwort(id, antwort({ vorbemerkungen: 'Neu [prüfen: Bauzeit]' })).vorschlaege[0]!);
    expect(befunde().find((b) => b.text.includes('offene Stelle'))).toMatchObject({ art: 'sperre', oz: ['Vorbemerkungen'] });
    expect(texte().join()).toContain('Vorbemerkungen enthalten Text von Copilot');
  });
  it('liest auch leicht beschädigtes JSON und lehnt fremde oder kaputte Antworten ab', () => {
    d.erstelleCopilotText(id, 'vorbemerkungen');
    const k = d.copilotText(id)!.kennung;
    expect(d.pruefeCopilotAntwort(id, `{"kennung": "${k}", "vorbemerkungen": "Zeile 1\nZeile 2",}`).vorschlaege[0]).toMatchObject({ nachher: 'Zeile 1\nZeile 2' });
    expect(d.pruefeCopilotAntwort(id, `{“kennung”: “${k}”, “vorbemerkungen”: “Text”}`).vorschlaege).toHaveLength(1);
    expect(() => d.pruefeCopilotAntwort(id, '{"kennung": "alt", "vorbemerkungen": "x"}')).toThrow('gehört nicht');
    expect(() => d.pruefeCopilotAntwort(id, 'Das kann ich nicht.')).toThrow('kein JSON');
    expect(() => d.pruefeCopilotAntwort(id, `{"kennung": "${k}", "vorbem`)).toThrow();
    d.erstelleCopilotText(id, 'leistungen');
    expect(() => d.pruefeCopilotAntwort(id, antwort({ leistungen: 'keine' }))).toThrow('Format');
  });
  it('KI-Markierung steht in keiner Ausschreibungsdatei, wohl aber in Excel', async () => {
    const lv = d.projekt(id).stand.lv!;
    d.speichereStand(id, { ausgabe: { ...d.projekt(id).stand.ausgabe!, vorbemerkungen: 'Text', kiVorbemerkungen: true }, gesehen: ['GESEHEN-X'], lv: { ...lv, titel: lv.titel.map((t) => ({ ...t, positionen: t.positionen.map((p) => ({ ...p, langtext: 'Ein Text', kiText: true, neu: true, textGeprueft: true })) })) } });
    const x = d.ausschreibung(id), alle = [JSON.stringify(x.lv), strFromU8(d.x83(id).bytes), ...Object.values(unzipSync(await schreibeWord(x.lv))).map((b) => strFromU8(b))];
    const doc = await oeffnePdf(await schreibePdf(x.lv));
    alle.push((await leseSeiten(doc)).map((s) => s.stuecke.map((y) => y.text).join(' ')).join('\n'), JSON.stringify(await doc.getMetadata()));
    for (const t of alle) expect(t).not.toMatch(/copilot|KI-Text|kiText|GESEHEN|kiVorbemerkungen/i);
    expect(Object.values(unzipSync(d.excel(id).bytes)).map((b) => strFromU8(b)).join()).toContain('Text von Copilot');
  });
  it('gelöschte Maßnahmen hinterlassen keine Anfrage', () => { d.erstelleCopilotText(id, 'leistungen'); d.loescheProjekt(id); expect(d.copilotText(id)).toBeNull(); });
  it('Ergebnisse lassen sich an die Oberfläche übergeben', () => { const a = d.erstelleCopilotText(id, 'leistungen'); expect(() => structuredClone([a, befunde(), d.pruefeinstellungen()])).not.toThrow(); });
});

it('Vergleich ergibt wieder beide Texte', () => {
  const v = vergleiche('Rohr liefern und verlegen', 'Rohr liefern, lagern und verlegen');
  expect(v.filter((x) => x.art !== 'weg').map((x) => x.text).join('')).toBe('Rohr liefern, lagern und verlegen');
  expect(v.filter((x) => x.art !== 'neu').map((x) => x.text).join('')).toBe('Rohr liefern und verlegen');
});
