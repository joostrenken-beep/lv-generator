import { describe, expect, it } from 'vitest';
import { BEISPIEL_LV, gaebXml, grossesLv, summeCent } from '../../src/beispiel/generator.ts';
import { beispielPdf, type PdfLayout } from '../../src/beispiel/pdf.ts';
import { importiereGaeb } from '../../src/kern/gaeb/importer.ts';
import { pruefeSummen, summiere } from '../../src/kern/gaeb/summen.ts';
import { baueDokument, erkenneLv, pdfDiagnose } from '../../src/kern/pdf/erkennung.ts';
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
