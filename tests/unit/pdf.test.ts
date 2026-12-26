import { describe, expect, it } from 'vitest';
import { BEISPIEL_LV, type BLv, gaebXml, grossesLv, summeCent } from '../../src/beispiel/generator.ts';
import { beispielPdf, type PdfLayout } from '../../src/beispiel/pdf.ts';
import { importiereGaeb } from '../../src/kern/gaeb/importer.ts';
import { pruefeSummen, summiere } from '../../src/kern/gaeb/summen.ts';
import { alsGruppe, baueDokument, erkenneLv, gruppeAufloesen, koennteGruppeSein, pdfDiagnose } from '../../src/kern/pdf/erkennung.ts';
import { bereinige, type PdfSeite } from '../../src/kern/pdf/zeilen.ts';
import { flach, ImportFehler, type LvDokument } from '../../src/kern/typen.ts';
import { leseSeiten, oeffnePdf } from '../../src/pdf/lesen.ts';

const seiten = async (b: Uint8Array) => { const d = await oeffnePdf(b); const s = await leseSeiten(d); await d.loadingTask.destroy(); return s; };
const lies = async (b: Uint8Array) => erkenneLv(await seiten(b), 'test.pdf');
const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as ImportFehler).code; } return 'kein Fehler'; };
const kern = (d: LvDokument) => [...flach(d.gliederung)].map(({ position: p }) => [p.oz, p.kurztext, p.menge?.toFixed(), p.einheit, p.ep?.toFixed(), p.inSumme ? p.gp?.toFixed() : null, p.inSumme]);
const xml = (lv = BEISPIEL_LV) => importiereGaeb('v.x86', new TextEncoder().encode(gaebXml(lv, '86')));

describe.each<PdfLayout>(['unter', 'zeile', 'marken'])('PDF-Layout „%s“', (layout) => {
  it('ergibt dieselben Positionen, Titel und Summen wie die X86', async () => {
    const e = await lies(beispielPdf(BEISPIEL_LV, { layout }));
    const d = baueDokument(e), v = xml();
    expect(kern(d)).toEqual(kern(v));
    expect(d.gliederung.map((g) => [g.oz, g.istLos, g.summe?.toFixed(2)])).toEqual(v.gliederung.map((g) => [g.oz, g.istLos, g.summe?.toFixed(2)]));
    expect(d.gliederung.flatMap((g) => g.untergliederung.map((u) => [u.oz, u.bezeichnung, u.summe?.toFixed(2)]))).toEqual(v.gliederung.flatMap((g) => g.untergliederung.map((u) => [u.oz, u.bezeichnung, u.summe?.toFixed(2)])));
    expect(d.summe!.toFixed(2)).toBe('159871.80');
    expect(pruefeSummen(d)).toEqual([]);
    expect(d.projektname).toBe(BEISPIEL_LV.projekt);
  });
  it('fügt Positionen über Seitenumbrüche ohne Kopfzeilen und Überträge zusammen', async () => {
    const lv = grossesLv(120);
    const s = await seiten(beispielPdf(lv, { layout }));
    expect(s.length).toBeGreaterThan(8);
    const d = baueDokument(erkenneLv(s, 'g.pdf'));
    expect(kern(d)).toEqual(kern(xml(lv)));
    for (const { position: p } of flach(d.gliederung)) {
      expect(p.langtext.split('\n')).toHaveLength(6);
      expect(p.langtext).not.toMatch(/Übertrag|Seite|Musterstadt|Druckdatum|EUR/);
    }
    expect(summiere(d.gliederung).gerechnet.times(100).toFixed(0)).toBe(summeCent(lv.titel).toString());
  });
});

/** Sammelgruppen als eigene Gliederungsstufe neben Einzelpositionen, dazu ein Titel ohne Unterstufe. */
const GRUPPEN: BLv = {
  ...BEISPIEL_LV, titel: [
    { nr: '01', name: 'Baustelle', pos: [{ nr: '0010', kurz: 'Baustelle einrichten', menge: 1000, einheit: 'psch', ep: 100000 }] },
    { nr: '02', name: 'Kanal', unter: [
      { nr: '01', name: 'Rohre', unter: [
        { nr: '0010', name: 'Steinzeugrohre', hinweis: 'Rohre liefern und verlegen.', pos: [
          { nr: '1', kurz: 'DN 200', menge: 10500, einheit: 'm', ep: 5025 }, { nr: '2', kurz: 'DN 250', lang: ['einschließlich Dichtung'], menge: 20000, einheit: 'm', ep: 6000 }] },
        { nr: '0020', name: 'Formstücke', pos: [{ nr: '1', kurz: 'Bogen', menge: 4000, einheit: 'St', ep: 3510 }] },
      ], pos: [{ nr: '0030', kurz: 'Dichtheitsprüfung', menge: 30500, einheit: 'm', ep: 410 }, { nr: '0040', kurz: 'Kamerabefahrung', menge: 30500, einheit: 'm', ep: 380 }] },
    ] },
  ],
};
const st = (text: string, y: number, x: number, schrift = 'a') => ({ text, x, y, breite: text.length * 5, hoehe: 10, schrift });
const tabelle = (z: string[][]): PdfSeite[] => [{ breite: 595, hoehe: 842, stuecke: z.flatMap((r, i) => r.flatMap((t, k) => (t ? [st(t, 100 + i * 12, [50, 125, 300, 335, 400, 480][k]!)] : []))) }];

describe('Sammelgruppen', () => {
  it.each<PdfLayout>(['unter', 'zeile', 'marken'])('ordnet Einzelpositionen mit Masse, EP und GP ihrer Gruppe zu („%s“)', async (layout) => {
    const e = await lies(beispielPdf(GRUPPEN, { layout })), d = baueDokument(e);
    expect(e.positionen.map((p) => [p.oz, p.kurztext, p.menge, p.ep, p.gp])).toEqual([
      ['01.0010', 'Baustelle einrichten', '1', '1000', '1000'],
      ['02.01.0010.1', 'DN 200', '10.5', '50.25', '527.63'], ['02.01.0010.2', 'DN 250', '20', '60', '1200'], ['02.01.0020.1', 'Bogen', '4', '35.1', '140.4'],
      ['02.01.0030', 'Dichtheitsprüfung', '30.5', '4.1', '125.05'], ['02.01.0040', 'Kamerabefahrung', '30.5', '3.8', '115.9']]);
    const rohre = d.gliederung[1]!.untergliederung[0]!;
    expect(rohre.untergliederung.map((g) => [g.oz, g.bezeichnung, g.hinweise, g.summe?.toFixed(2)])).toEqual([
      ['02.01.0010', 'Steinzeugrohre', ['Rohre liefern und verlegen.'], '1727.63'], ['02.01.0020', 'Formstücke', [], '140.40']]);
    expect(rohre.positionen).toHaveLength(2);
    expect(pruefeSummen(d)).toEqual([]);
    expect(d.meldungen).toEqual([]);
  });
  const gleich = tabelle([['01', 'Kanal'], ['01.0010', 'Steinzeugrohre verlegen'], ['', 'einschließlich Bettung'], ['01.0020', 'DN 200', '10,00', 'm', '50,00', '500,00'], ['01.0030', 'DN 250', '20,00', 'm', '60,00', '1.200,00'],
    ['01.0040', 'Schächte setzen'], ['01.0050', 'DN 1000', '2,00', 'St', '900,00', '1.800,00']]);
  it('schlägt Gruppen auf gleicher Nummernstufe nur vor und bildet sie auf Wunsch', () => {
    const e = erkenneLv(gleich, 'g.pdf');
    const vor = e.positionen.filter((p) => koennteGruppeSein(e, p));
    expect(vor.map((p) => p.oz)).toEqual(['01.0010', '01.0040']);
    const g = alsGruppe(e, vor[0]!);
    const d = baueDokument(g);
    expect(d.gliederung[0]!.untergliederung[0]).toMatchObject({ oz: '01.0010', bezeichnung: 'Steinzeugrohre verlegen', hinweise: ['einschließlich Bettung'] });
    expect(d.gliederung[0]!.untergliederung[0]!.positionen.map((p) => p.oz)).toEqual(['01.0020', '01.0030']);
    expect(d.gliederung[0]!.positionen.map((p) => p.oz)).toEqual(['01.0040', '01.0050']);
    expect(summiere(d.gliederung).gerechnet.toFixed(2)).toBe('3500.00');
    expect(gruppeAufloesen(g, g.titel.at(-1)!)).toEqual(e);
  });
  it('meldet Überschriften ohne Nummer', () => {
    const e = erkenneLv(tabelle([['01', 'Kanal'], ...[1, 2, 3, 4, 5].flatMap((n) => [[`01.00${n}0`, `Leistung ${n}`], ['', '', '2,00', 'St', '5,00', '10,00'], ...(n === 2 ? [['', 'Schachtbauwerke']] : [])])]), 'u.pdf');
    expect(e.meldungen.map((m) => [m.code, m.oz])).toEqual([['pdf-text-nach-menge', '01.0020']]);
  });
  it('hält nummerierte Aufzählungen im Langtext nicht für Unterpositionen', () => {
    const e = erkenneLv(tabelle([['1', 'Kanal'], ['1.1', 'Erde'], ['1.1.10', 'Graben'], ['1.2', 'mit Verbau'], ['1.3', 'und Handschachtung'], ['', '', '2,00', 'St', '5,00', '10,00'], ['1.1.20', 'Abfuhr', '2,00', 'St', '5,00', '10,00'], ['1.1.30', 'Einbau', '2,00', 'St', '5,00', '10,00']]), 'a.pdf');
    expect(e.positionen.map((p) => [p.oz, p.gp])).toEqual([['1.1.10', '10'], ['1.1.20', '10'], ['1.1.30', '10']]);
  });
});

describe('PDF-Besonderheiten', () => {
  it('liest ein LV ohne Preise und lässt die Preise leer', async () => {
    const d = baueDokument(await lies(beispielPdf(BEISPIEL_LV, { ohnePreise: true })));
    expect([...flach(d.gliederung)]).toHaveLength(17);
    expect([...flach(d.gliederung)].every((f) => f.position.ep === null && f.position.gp === null)).toBe(true);
    expect(pruefeSummen(d)).toEqual([]);
  });
  it('übernimmt Langtext, Hinweise und Vorbemerkungen', async () => {
    const e = await lies(beispielPdf(BEISPIEL_LV));
    expect(e.positionen[3]!.langtext).toBe('Boden für Rohrgraben profilgerecht lösen, laden und fördern.\nTiefe über 1,75 bis 3,50 m.');
    expect(e.vorbemerkungen[0]).toContain('vollständig erfunden');
    expect(e.titel.find((t) => t.oz === '01.01')!.hinweise).toEqual(['Die Zufahrt für Anlieger ist aufrechtzuerhalten.']);
  });
  it('markiert die drei Zahlen, wenn Menge × EP nicht den GP ergibt', async () => {
    // Gleich langer Austausch, damit das PDF gültig bleibt.
    const b = Buffer.from(beispielPdf(BEISPIEL_LV)).toString('latin1').replace('(3.412,47)', '(3.421,47)');
    const e = await lies(Uint8Array.from(Buffer.from(b, 'latin1')));
    const p = e.positionen.find((x) => x.oz === '01.02.0060')!;
    expect(p.gp).toBe('3421.47');
    expect(p.unsicher).toEqual(expect.arrayContaining(['menge', 'ep', 'gp']));
    expect(pruefeSummen(baueDokument(e)).map((m) => m.code)).toContain('gp-abweichung');
  });
  it('nennt entfernte Kopfzeilen und lässt gleichlautenden Text im Innern stehen', () => {
    const st = (text: string, y: number, x = 125) => ({ text, x, y, breite: text.length * 5, hoehe: 10, schrift: 'a' });
    const s = [1, 2, 3, 4].map((n): PdfSeite => ({ breite: 595, hoehe: 842, stuecke: [
      st('Kopf der Firma', 40), st(`01.01.00${n}0`, 100, 50), st(`Rohr Nummer ${n}${n} verlegen`, 100), st('Immer gleicher Langtext', 112), st('5,00 m', 124, 300), st('Fuß', 800)] }));
    const e = erkenneLv(s, 'k.pdf');
    expect(e.positionen.map((p) => p.langtext)).toEqual(Array(4).fill('Immer gleicher Langtext'));
    expect(e.entfernt).toEqual(['Kopf der Firma', 'Fuß']);
  });
  it('hält Datumsangaben und Aufzählungen am linken Rand nicht für Positionen', async () => {
    const lv = structuredClone(BEISPIEL_LV);
    lv.titel[0]!.unter![1]!.pos![1]!.lang = ['Ausführung nach DIN 18300 bis 15.03.2024.', '1.1 Aushub', '1.2 Verfüllung mit 3,50 m'];
    expect((await lies(beispielPdf(lv))).positionen).toHaveLength(17);
  });
  it('lehnt PDF ohne Textebene, defekte und positionslose PDF ab', async () => {
    expect(await code(lies(beispielPdf(BEISPIEL_LV, { nurBild: true })))).toBe('pdf-ohne-text');
    expect(await code(lies(new TextEncoder().encode('%PDF-1.4 kaputt')))).toBe('pdf-defekt');
    const brief: PdfSeite = { breite: 595, hoehe: 842, stuecke: [{ text: 'Sehr geehrte Damen und Herren, dies ist nur ein Brief.', x: 50, y: 100, breite: 300, hoehe: 10, schrift: 'a' }] };
    expect(() => erkenneLv([brief], 'b.pdf')).toThrow('keine Ordnungszahlen');
  });
  it('erkennt zerlegte Zeichen, hochgestellte Einheiten und breite Leerräume', () => {
    const st = (text: string, x: number, y: number, breite: number, hoehe = 10) => ({ text, x, y, breite, hoehe, schrift: 'a' });
    const s: PdfSeite = { breite: 595, hoehe: 842, stuecke: [
      ...[...'01.01.0010'].map((c, i) => st(c, 50 + i * 5, 300, 5)), st('Pflaster aufnehmen', 125, 300, 90),
      st('12,50', 300, 314, 25), st('m', 330, 314, 8), st('2', 338, 310, 4, 6), st('10,00          125,00', 400, 314, 140)] };
    expect(erkenneLv([s], 'z.pdf').positionen[0]).toMatchObject({ oz: '01.01.0010', kurztext: 'Pflaster aufnehmen', menge: '12.5', einheit: 'm2', ep: '10', gp: '125', unsicher: [] });
  });
  it('entfernt nur echte Übertragszeilen', () => {
    const st = (text: string, y: number, x = 125) => ({ text, x, y, breite: text.length * 5, hoehe: 10, schrift: 'a' });
    const s: PdfSeite = { breite: 595, hoehe: 842, stuecke: [st('1.10', 300, 50), st('Kabel ziehen', 300), st('Vortrag der Messwerte durch den AN', 312), st('Übertrag von Seite 1: 1.234,00 EUR', 324), st('5,00 m', 336, 300)] };
    expect(erkenneLv([s], 'u.pdf').positionen[0]!.langtext).toBe('Vortrag der Messwerte durch den AN');
  });
  it('Diagnosebericht enthält keine Inhalte', async () => {
    const s = await seiten(beispielPdf(BEISPIEL_LV));
    const t = pdfDiagnose(s, erkenneLv(s, 'x.pdf'));
    expect(t).toContain('OZ3');
    for (const w of ['Baustelle', 'Musterstadt', 'Beispielstraße', '01.02', '29.847', 'Rohr', 'Verbau']) expect(t).not.toContain(w);
    expect(bereinige(s).uebertraege).toBeGreaterThan(1);
  });
});
