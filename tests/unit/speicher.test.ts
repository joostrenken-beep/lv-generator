import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { BEISPIEL_LV, gaebXml, grossesLv } from '../../src/beispiel/generator.ts';
import { beispielPdf } from '../../src/beispiel/pdf.ts';
import { erkenneLv } from '../../src/kern/pdf/erkennung.ts';
import { leseSeiten, oeffnePdf } from '../../src/pdf/lesen.ts';
import { MIGRATIONEN } from '../../src/speicher/migrationen.ts';
import { Dienst, type Metadaten, speicherAblage } from '../../src/speicher/dienst.ts';
import { entschluessele, verschluessele } from '../../src/speicher/sicherung.ts';

const b = (s: string) => new TextEncoder().encode(s);
const x = (ph: '83' | '84' | '86') => b(gaebXml(BEISPIEL_LV, ph));
const sqlite3 = await sqlite3InitModule();
const neu = async () => { const d = new Dienst(sqlite3, speicherAblage(sqlite3)); await d.starte(); return d; };
const PASS = 'Testpasswort 1';

let d: Dienst;
beforeEach(async () => { d = await neu(); });
const importiere = async (ph: '83' | '84' | '86', basis: number | null = null, m: Partial<Metadaten> = {}) => {
  const v = await d.pruefeImport(`b.x${ph}`, x(ph), basis);
  return d.speichere(`b.x${ph}`, x(ph), { ...v.vorschlag, ...m }, basis);
};

describe('Import in die Datenbank', () => {
  it('speichert alles wieder auffindbar', async () => {
    const id = await importiere('86');
    const { lv, gliederung, vorbemerkungen, meldungen } = d.lvDetail(id);
    expect(lv).toMatchObject({ projekt: 'Kanalerneuerung Beispielstraße', ort: 'Musterstadt', preisstand: '2024-03', preisart: 'auftrag', bieter: 'Erfundene Tiefbau GmbH', summeGerechnet: '159871.80', anzahl: 17 });
    expect(gliederung[0]!.unter[1]!.positionen[1]).toMatchObject({ oz: '01.02.0020', menge: '1048.375', ep: '28.47', gp: '29847.24', inSumme: true });
    expect(gliederung[0]!.unter[1]!.positionen[3]).toMatchObject({ art: 'alternativ', inSumme: false });
    expect(vorbemerkungen).toHaveLength(2);
    expect(meldungen).toEqual([]);
  });
  it('schlägt die passende X83 vor und verknüpft', async () => {
    const x83 = await importiere('83');
    const vor = await d.pruefeImport('b.x84', x('84'), null);
    expect(vor).toMatchObject({ brauchtTexte: true, x83: [{ id: x83, treffer: 17 }] });
    const x84 = await importiere('84', x83);
    expect(d.lvDetail(x84).gliederung[0]!.unter[1]!.positionen[3]).toMatchObject({ kurztext: 'Verbau, Gleitschienen', art: 'alternativ', ep: '18.4' });
    expect(d.lvDetail(x84).lv).toMatchObject({ basisLvId: x83, fehler: 0, warnungen: 0, summeGerechnet: '159871.80' });
    d.loesche(x83);
    expect(d.lvDetail(x84).lv.basisLvId).toBeNull();
    expect(d.lvDetail(x84).gliederung[0]!.unter[1]!.positionen[3]!.kurztext).toBe('Verbau, Gleitschienen');
  });
  it('sperrt dieselbe Datei und warnt bei gleichem Inhalt', async () => {
    await importiere('86');
    expect((await d.pruefeImport('kopie.x86', x('86'), null)).doppelt?.art).toBe('datei');
    await expect(importiere('86')).rejects.toThrow('bereits importiert');
    const andereDatei = b(gaebXml(BEISPIEL_LV, '86').replace('12:00:00', '13:30:00'));
    expect((await d.pruefeImport('n.x86', andereDatei, null)).doppelt?.art).toBe('inhalt');
    expect(d.listeLvs()).toHaveLength(1);
  });
  it('verlangt Pflichtangaben und hinterlässt bei Fehlern nichts', async () => {
    await expect(importiere('86', null, { projekt: ' ' })).rejects.toThrow('Projektnamen');
    await expect(importiere('86', null, { preisstand: '2024-13' })).rejects.toThrow('Preisstand');
    expect(d.projekte()).toEqual([]);
  });
  it('löscht LV samt Inhalt und leerem Projekt', async () => {
    d.loesche(await importiere('86'));
    expect(d.listeLvs()).toEqual([]);
    expect(d.projekte()).toEqual([]);
  });
  it('verknüpft auch nachträglich', async () => {
    const x84 = await importiere('84'), x83 = await importiere('83');
    expect(d.lvDetail(x84).lv).toMatchObject({ summeGerechnet: '192463.60' });
    d.verknuepfeNachtraeglich(x84, x83);
    expect(d.lvDetail(x84).lv).toMatchObject({ basisLvId: x83, summeGerechnet: '159871.80', warnungen: 0, fehler: 0 });
  });
  it('ändert Metadaten und räumt leere Projekte auf', async () => {
    const id = await importiere('86');
    d.aendereMetadaten(id, { ...d.lvDetail(id).lv, projekt: 'Anderes Projekt', preisstand: '2025-02' });
    expect(d.lvDetail(id).lv).toMatchObject({ projekt: 'Anderes Projekt', ort: 'Musterstadt', preisstand: '2025-02' });
    expect(d.projekte()).toHaveLength(1);
  });
  it('fasst LVs desselben Projekts zusammen', async () => {
    await importiere('83'); await importiere('86');
    expect(d.projekte()).toHaveLength(1);
  });
  it('speichert 2.000 Positionen', async () => {
    const g = b(gaebXml(grossesLv(2000), '86'));
    const v = await d.pruefeImport('g.x86', g, null);
    const id = await d.speichere('g.x86', g, v.vorschlag, null);
    expect(d.lvDetail(id).lv.anzahl).toBe(2000);
  });
});

describe('PDF in der Datenbank', () => {
  const pdf = beispielPdf(BEISPIEL_LV);
  const erkenne = async () => erkenneLv(await leseSeiten(await oeffnePdf(pdf)), 'a.pdf');
  const meta: Metadaten = { projekt: 'P', ort: '', massnahmenart: '', bezeichnung: 'B', preisstand: '2024-03', vergabeart: '', preisart: 'angebot', bieter: '' };

  it('speichert den geprüften Stand mit Seitenangabe', async () => {
    const e = await erkenne();
    e.positionen[0]!.kurztext = 'Von Hand korrigiert';
    d.beginneEntwurf('a.pdf', pdf, e);
    const id = await d.speicherePdf('a.pdf', pdf, meta, e, null);
    expect(d.entwurf()).toBeNull();
    const { lv, gliederung } = d.lvDetail(id);
    expect(lv).toMatchObject({ phase: 'pdf', anzahl: 17, summeAngegeben: '159871.8', summeGerechnet: '159871.80', fehler: 0 });
    expect(gliederung[0]!.unter[0]!.positionen[0]).toMatchObject({ kurztext: 'Von Hand korrigiert', seite: 1 });
    expect((await d.pruefePdf(pdf, '1.00', 1, null))?.art).toBe('datei');
    await expect(d.speicherePdf('b.pdf', pdf, meta, e, null)).rejects.toThrow('bereits importiert');
  });
  it('verlangt die Preisart', async () => {
    await expect(d.speicherePdf('a.pdf', pdf, { ...meta, preisart: '' as 'angebot' }, await erkenne(), null)).rejects.toThrow('Preisart');
    expect(d.listeLvs()).toEqual([]);
  });
  it('warnt, wenn dasselbe LV schon als GAEB-Datei vorliegt', async () => {
    await importiere('86');
    expect((await d.pruefePdf(pdf, '159871.80', 17, null))?.art).toBe('inhalt');
  });
  it('korrigiert ein gespeichertes LV ohne Verdopplung und setzt den Entwurf fort', async () => {
    const id = await d.speicherePdf('a.pdf', pdf, meta, await erkenne(), null);
    d.entwurfAusLv(id);
    const w = d.entwurf()!;
    expect(w).toMatchObject({ dateiname: 'a.pdf', ersetzt: id });
    expect(w.bytes).toEqual(pdf);
    w.erkannt.positionen.pop();
    d.aktualisiereEntwurf(w.erkannt);
    expect(await d.speicherePdf(w.dateiname, w.bytes, { ...meta, projekt: 'Neu' }, d.entwurf()!.erkannt, id)).toBe(id);
    expect(d.listeLvs()).toHaveLength(1);
    expect(d.lvDetail(id).lv).toMatchObject({ anzahl: 16, projekt: 'Neu' });
    expect(d.lvDetail(id).lv.fehler).toBeGreaterThan(0);
  });
});

it('übernimmt Bestände der ersten veröffentlichten Version', async () => {
  const alt = new sqlite3.oo1.DB(':memory:');
  alt.exec(MIGRATIONEN[0]!);
  alt.exec("PRAGMA user_version = 1; INSERT INTO schema_datei VALUES ('alt.xsd', x'00');");
  const ablage = speicherAblage(sqlite3);
  await ablage.ersetze(sqlite3.capi.sqlite3_js_db_export(alt) as Uint8Array<ArrayBuffer>);
  d = new Dienst(sqlite3, ablage);
  await d.starte();
  expect(d.schemata()).toEqual(['alt.xsd']);
  await importiere('86');
  expect(d.lvDetail(1).gliederung[0]!.unter[0]!.positionen[0]!.seite).toBeNull();
});

describe('Sicherung', () => {
  it('stellt den Bestand auf einem anderen Gerät wieder her', async () => {
    await importiere('86');
    expect(d.status().ungesichert).toBe(true);
    const datei = await d.sichere(PASS);
    expect(d.status().ungesichert).toBe(true);
    d.bestaetigeSicherung();
    expect(d.status().ungesichert).toBe(false);
    const vorher = d.lvDetail(1);
    d = await neu();
    await d.stelleWiederHer(datei, PASS);
    expect(d.lvDetail(1)).toEqual(vorher);
    await importiere('83');
    expect(d.listeLvs()).toHaveLength(2);
  });
  it('enthält keinen lesbaren Inhalt', async () => {
    await importiere('86');
    const roh = Buffer.from(await d.sichere(PASS)).toString('latin1');
    for (const s of ['SQLite', 'Tiefbau', 'Musterstadt']) expect(roh).not.toContain(s);
  });
  it('lässt den Bestand bei falschem Passwort oder defekter Datei unberührt', async () => {
    await importiere('86');
    const datei = await d.sichere(PASS);
    await expect(d.stelleWiederHer(datei, 'falsches Passwort')).rejects.toThrow('Passwort ist falsch');
    const kaputt = datei.slice(); kaputt[100]! ^= 1;
    await expect(d.stelleWiederHer(kaputt, PASS)).rejects.toThrow('beschädigt');
    await expect(d.stelleWiederHer(b('irgendwas'), PASS)).rejects.toThrow('keine Sicherungsdatei');
    await expect(d.stelleWiederHer(await verschluessele(b('keine Datenbank'), PASS), PASS)).rejects.toThrow('keine gültige Datenbank');
    await expect(d.sichere('kurz')).rejects.toThrow('mindestens 10');
    expect(d.listeLvs()).toHaveLength(1);
  });
  it('ist umkehrbar', async () => expect(await entschluessele(await verschluessele(b('äöü'), PASS), PASS)).toEqual(b('äöü')));
});

it('übernimmt Schemadateien direkt aus dem ZIP von gaeb.de', async () => {
  const d = await neu(), x = new Uint8Array([60]);
  d.speichereSchemata([{ name: 'Paket.zip', inhalt: zipSync({ 'ordner/A_83_3.3.xsd': x, 'liesmich.txt': x }) }]);
  expect(d.schemata()).toEqual(['A_83_3.3.xsd']);
  expect(() => d.speichereSchemata([{ name: 'leer.zip', inhalt: zipSync({ 'a.txt': x }) }])).toThrow('keine Schemadatei');
  expect(() => d.speichereSchemata([{ name: 'kaputt.zip', inhalt: x }])).toThrow('nicht öffnen');
});
