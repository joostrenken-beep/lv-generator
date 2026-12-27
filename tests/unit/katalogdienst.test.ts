import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { beforeEach, describe, expect, it } from 'vitest';
import { BEISPIEL_LV, type BLv, type BPhase, gaebXml, grossesLv } from '../../src/beispiel/generator.ts';
import { beispielPdf } from '../../src/beispiel/pdf.ts';
import { erkenneLv } from '../../src/kern/pdf/erkennung.ts';
import { leseSeiten, oeffnePdf } from '../../src/pdf/lesen.ts';
import { type Preisart, speicherAblage } from '../../src/speicher/dienst.ts';
import { KatalogDienst } from '../../src/speicher/katalog.ts';
import { MIGRATIONEN } from '../../src/speicher/migrationen.ts';

const sqlite3 = await sqlite3InitModule();
const b = (s: string) => new TextEncoder().encode(s);
let d: KatalogDienst;
const neu = async () => { const x = new KatalogDienst(sqlite3, speicherAblage(sqlite3)); await x.starte(); Object.assign(x, { heute: () => '2025-11' }); return x; };
beforeEach(async () => { d = await neu(); });

const lade = async (lv: BLv, ph: BPhase, preisart: Preisart, preisstand: string, projekt = lv.projekt) => {
  const x = b(gaebXml(lv, ph)), v = await d.pruefeImport('x', x, null);
  return d.speichere(`${projekt}.x${ph}`, x, { ...v.vorschlag, projekt, preisart, preisstand, bezeichnung: `${projekt} ${preisart}` }, null);
};
/** Ein LV mit einer Rohrposition; Text und Preis je Projekt verschieden. */
const rohr = (kurz: string, ep: number, einheit = 'm', menge = 100000): BLv => ({ ...BEISPIEL_LV, titel: [{ nr: '01', name: 'Rohrleitungen', pos: [{ nr: '0010', kurz, einheit, menge, ep }] }] });
const such = (text = '', f = {}) => d.suche({ text, bereich: '', nennweite: '', einheit: '', ab: 0, ...f });

describe('Suche', () => {
  beforeEach(async () => { await lade(BEISPIEL_LV, '86', 'auftrag', '2024-03'); });
  it.each([['steinzeug', 1], ['ROHR', 5], ['DN 250', 1], ['dn250 steinzeug', 1], ['profilgerecht', 1], ['Verbau gleitschienen', 1], ['15 t', 1], ['Straße "', 0], ["'; DROP TABLE suche; --", 0], ['%', 0], ['', 17]])('„%s“ findet %i', (t, n) => expect(such(t).anzahl).toBe(n));
  it('findet Umlaute unabhängig von Groß- und Kleinschreibung', () => expect(such('SCHÄCHTE').anzahl).toBe(4));
  it('filtert nach Leistungsbereich, Nennweite und Einheit', () => {
    expect(such('', { bereich: 'Verbau' }).funde.map((f) => f.oz)).toEqual(['01.02.0030', '01.02.0040']);
    expect(such('', { nennweite: 'DN 300' }).anzahl).toBe(2);
    expect(such('', { einheit: 'h' }).anzahl).toBe(2);
    expect(such('', { bereich: '-' }).anzahl).toBe(1);
    expect(d.filterwerte().nennweiten).toEqual(['DN 150', 'DN 250', 'DN 300', 'DN 1000']);
  });
  it('vergisst gelöschte LVs', () => { d.loesche(1); expect(such('steinzeug').anzahl).toBe(0); expect(d.filterwerte().bereiche).toEqual([]); });
});

describe('Korrektur der Einordnung', () => {
  it('geht vor und übersteht neue Regeln und PDF-Korrektur', async () => {
    const pdf = beispielPdf(BEISPIEL_LV), e = erkenneLv(await leseSeiten(await oeffnePdf(pdf)), 'a.pdf');
    const m = { projekt: 'P', ort: '', massnahmenart: '', bezeichnung: 'B', preisstand: '2024-03', vergabeart: '', preisart: 'angebot' as const, bieter: '' };
    const lv = await d.speicherePdf('a.pdf', pdf, m, e, null);
    const id = such('steinzeug').funde[0]!.id;
    d.aendereEinordnung(id, 'Anschlussleitungen', { ...d.katalogDetail(id).merkmale, Nennweite: '200' });
    expect(d.katalogDetail(id).hand).toEqual({ bereich: 'Anschlussleitungen', merkmale: { Nennweite: 'DN 200' } });
    e.positionen[0]!.kurztext = 'geändert';
    await d.speicherePdf('a.pdf', pdf, m, e, lv);
    expect(such('DN 200 steinzeug').funde[0]).toMatchObject({ bereich: 'Anschlussleitungen' });
    d.aendereEinordnung(such('steinzeug').funde[0]!.id, 'Rohrleitungen', { Nennweite: 'DN 250', Werkstoff: 'Steinzeug' });
    expect(d.katalogDetail(such('steinzeug').funde[0]!.id).hand).toEqual({});
  });
  it('ordnet Bestände aus älteren Versionen nachträglich ein', async () => {
    await lade(BEISPIEL_LV, '86', 'auftrag', '2024-03');
    // Stand vor Etappe 2 herstellen: Tabellen der dritten Fassung entfernen.
    const db = (d as unknown as { db: { exec(s: string): void } }).db;
    db.exec('DROP TRIGGER einordnung_weg; DROP TABLE suche; DROP TABLE einordnung; DROP TABLE katalog_zuordnung; DROP TABLE katalog_position; DROP TABLE katalog_abgelehnt; DROP TABLE preisindex; DROP TABLE projekt_plan; DROP TABLE projekt_verlauf; DROP TABLE projekt; DROP TABLE vorlage; DROP TABLE regelwert; DROP TABLE langtextvorlage; DELETE FROM einstellung; PRAGMA user_version = 2;');
    const ablage = speicherAblage(sqlite3);
    await ablage.ersetze(sqlite3.capi.sqlite3_js_db_export(db as never) as Uint8Array<ArrayBuffer>);
    d = new KatalogDienst(sqlite3, ablage);
    await d.starte();
    expect(MIGRATIONEN).toHaveLength(5);
    expect(such('steinzeug').funde[0]).toMatchObject({ bereich: 'Rohrleitungen' });
  });
});

describe('Zusammenfassen und Preise', () => {
  const A = 'Rohr Steinzeug DN 250 verlegen', B = 'Steinzeugrohr DN 250 liefern und verlegen';
  beforeEach(async () => {
    await lade(rohr(A, 10000), '86', 'auftrag', '2022-02', 'A');
    await lade(rohr(B, 9000, 'lfm'), '84', 'angebot', '2022-02', 'A');
    await lade(rohr(B, 12000), '86', 'angebot', '2024-01', 'B');
    await lade(rohr(A, 13000), '86', 'auftrag', '2025-10', 'C');
    await lade(rohr('Rohr Steinzeug DN 300 verlegen', 20000), '86', 'auftrag', '2025-10', 'D');
  });
  const mitText = () => such('steinzeug').funde.filter((f) => f.name.includes('250'));

  it('schlägt vor, fasst aber erst nach Bestätigung zusammen', () => {
    const v = d.gruppenVorschlaege();
    expect(v.anzahl).toBe(1);
    expect(v.liste[0]!.positionen).toHaveLength(3);
    expect(d.katalogDetail(v.liste[0]!.positionen[0]!.id).gruppe).toBeNull();
    d.fasseZusammen(v.liste[0]!.positionen.map((p) => p.id), 'Steinzeug DN 250');
    expect(d.gruppenVorschlaege().anzahl).toBe(0);
    expect(d.katalogDetail(v.liste[0]!.positionen[0]!.id).gruppe).toMatchObject({ name: 'Steinzeug DN 250' });
  });
  it('rechnet den Median mit Index: 100×132/110=120, 120×132/120=132, 130×1=130 → 130', () => {
    d.importiereIndex('Reihe;Basisjahr;Jahr;Quartal;Wert\nOK;2021;2022;1;110\nOK;2021;2024;1;120\nOK;2021;2025;4;132');
    const ids = mitText().map((f) => f.id);
    d.fasseZusammen(ids, '');
    const p = d.katalogDetail(ids[0]!).preise!;
    expect(p).toMatchObject({ anzahlWerte: 3, min: '120.00', median: '130.00', max: '132.00', ziel: '2025-Q4', reihe: 'OK (2021 = 100)', juengster: { ep: '130', preisstand: '2025-10' }, warnungen: [] });
    expect(p.zeilen.map((z) => [z.projekt, z.wert, z.faktor])).toEqual([['C', '130.00', '1.0000'], ['B', '132.00', '1.1000'], ['A', '120.00', '1.2000']]);
    expect(d.katalogDetail(ids[0]!, '9999').preise!.warnungen.join()).toContain('viel größer');
  });
  it('ohne Index: Originalpreise mit Hinweis, Median 120', () => {
    const ids = mitText().map((f) => f.id);
    d.fasseZusammen(ids, '');
    expect(d.katalogDetail(ids[0]!).preise).toMatchObject({ median: '120.00', reihe: '', warnungen: [expect.stringContaining('Originalpreise')] });
  });
  it('merkt sich Ablehnungen und herausgelöste Positionen', () => {
    const ids = d.gruppenVorschlaege().liste[0]!.positionen.map((p) => p.id);
    d.fasseZusammen(ids, '');
    d.loeseAusGruppe(ids[2]!);
    expect(d.gruppenVorschlaege().anzahl).toBe(0);
    d.loeseAusGruppe(ids[1]!);
    expect(d.katalogDetail(ids[0]!).gruppe).toBeNull();
    d.lehneAb(ids);
    expect(d.gruppenVorschlaege().anzahl).toBe(0);
  });
  it('sperrt verschiedene Einheiten auch von Hand', async () => {
    await lade(rohr(A, 5000, 'St'), '86', 'auftrag', '2025-01', 'E');
    const st = such('', { einheit: 'St' }).funde[0]!.id;
    expect(() => d.fasseZusammen([st, mitText()[0]!.id === st ? mitText()[1]!.id : mitText()[0]!.id], '')).toThrow('verschiedenen Einheiten');
  });
  it('zeigt ähnliche Positionen mit dem Hinderungsgrund', () => {
    const dn300 = such('DN 300').funde[0]!.id;
    const a = d.katalogDetail(dn300).aehnliche;
    expect(a).toHaveLength(3);
    expect(a[0]!.unterschiede.join()).toContain('Nennweite DN 300 / DN 250');
  });
  it('schlägt neue Positionen für bestehende Gruppen vor', async () => {
    const g = d.fasseZusammen(d.gruppenVorschlaege().liste[0]!.positionen.map((p) => p.id), 'G');
    await lade(rohr(A, 14000), '86', 'auftrag', '2025-11', 'F');
    const v = d.gruppenVorschlaege().liste[0]!;
    expect(v).toMatchObject({ gruppe: g, name: 'G' });
    d.fasseZusammen(v.positionen.map((p) => p.id), v.name);
    expect(d.katalogDetail(v.positionen[0]!.id).gruppe!.mitglieder).toHaveLength(4);
  });
  it('bleibt bei großem Bestand schnell', async () => {
    await lade(grossesLv(2000), '86', 'auftrag', '2024-01', 'G1');
    const t = Date.now();
    d.gruppenVorschlaege();
    const id = such('Rohr DN 300 Variante').funde[0]!.id;
    d.katalogDetail(id);
    expect(Date.now() - t).toBeLessThan(1500);
  });
});
