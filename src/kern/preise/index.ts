import { Dez, leseDeutscheZahl } from '../zahl.ts';

export interface Indexwert { reihe: string; basisjahr: string; quartal: string; wert: string }
/** Eine Reihe mit einem Basisjahr. Werte verschiedener Basisjahre sind nicht vergleichbar und bleiben getrennt. */
export type Indexreihe = Map<string, string>;

export const quartalAus = (preisstand: string): string | null =>
  (/^\d{4}-(0[1-9]|1[0-2])$/.test(preisstand) ? `${preisstand.slice(0, 4)}-Q${Math.ceil(Number(preisstand.slice(5)) / 3)}` : null);
export const reihenname = (w: { reihe: string; basisjahr: string }) => `${w.reihe} (${w.basisjahr} = 100)`;

const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
const SPALTEN = ['reihe', 'basisjahr', 'jahr', 'quartal', 'wert'] as const;

export class IndexFehler extends Error {}

/** CSV mit Kopfzeile Reihe;Basisjahr;Jahr;Quartal;Wert. Quartal: 1 bis 4, „Q1“ oder Monatsname. Alles oder nichts. */
export function leseIndexCsv(text: string): Indexwert[] {
  const zeilen = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const kopf = zeilen.findIndex((z) => z.trim() !== '');
  if (kopf < 0) throw new IndexFehler('Die Datei ist leer.');
  const trenner = zeilen[kopf]!.includes(';') ? ';' : zeilen[kopf]!.includes('\t') ? '\t' : ',';
  const teile = (z: string) => z.split(trenner).map((s) => s.trim().replace(/^"(.*)"$/, '$1').trim());
  const namen = teile(zeilen[kopf]!).map((s) => s.toLowerCase());
  const fehlt = SPALTEN.filter((s) => !namen.includes(s));
  if (fehlt.length) throw new IndexFehler(`In der ersten Zeile fehlen Spalten: ${fehlt.join(', ')}. Erwartet wird: Reihe;Basisjahr;Jahr;Quartal;Wert`);
  const aus: Indexwert[] = [], fehler: string[] = [], gesehen = new Map<string, string>();
  zeilen.forEach((z, i) => {
    if (i <= kopf || z.trim() === '') return;
    const t = teile(z), feld = (s: (typeof SPALTEN)[number]) => t[namen.indexOf(s)] ?? '';
    const q = feld('quartal').toLowerCase(), monat = MONATE.indexOf(q);
    const nr = monat >= 0 ? Math.floor(monat / 3) + 1 : Number(q.match(/^q?([1-4])\.?(?:\s*(?:quartal|vj\.?|vierteljahr))?$/)?.[1] ?? 0);
    const wert = leseDeutscheZahl(feld('wert'));
    const grund = !feld('reihe') ? 'Name der Reihe fehlt' : !/^\d{4}$/.test(feld('basisjahr')) ? 'Basisjahr ist keine Jahreszahl' : !/^\d{4}$/.test(feld('jahr')) ? 'Jahr ist keine Jahreszahl'
      : !nr ? 'Quartal ist ungültig' : !wert || !wert.gt(0) ? 'Wert ist keine Zahl größer 0 (Schreibweise 123,4)' : '';
    if (grund) { fehler.push(`Zeile ${i + 1}: ${grund}.`); return; }
    const w = { reihe: feld('reihe'), basisjahr: feld('basisjahr'), quartal: `${feld('jahr')}-Q${nr}`, wert: wert!.toFixed() };
    const s = `${reihenname(w)}|${w.quartal}`, vor = gesehen.get(s);
    if (vor !== undefined && vor !== w.wert) { fehler.push(`Zeile ${i + 1}: Für ${w.quartal} stehen zwei verschiedene Werte in der Datei.`); return; }
    if (vor === undefined) { gesehen.set(s, w.wert); aus.push(w); }
  });
  if (fehler.length) throw new IndexFehler(fehler.slice(0, 5).join(' ') + (fehler.length > 5 ? ` Und ${fehler.length - 5} weitere Fehler.` : '') + ' Es wurde nichts übernommen.');
  if (!aus.length) throw new IndexFehler('Die Datei enthält keine Indexwerte.');
  return aus;
}

export interface Hochrechnung { faktor: Dez; von: string; nach: string; /** Zielquartal fehlt, letzter Wert davor verwendet */ ersatz: boolean }

/** Faktor Index(Ziel) / Index(Quelle). Fehlt der Quellwert, gibt es keinen Faktor. */
export function rechneFaktor(reihe: Indexreihe | null, quelle: string | null, ziel: string): Hochrechnung | null {
  if (!reihe || !quelle) return null;
  const q = reihe.get(quelle);
  const nach = reihe.has(ziel) ? ziel : [...reihe.keys()].filter((k) => k < ziel).sort().at(-1);
  if (q === undefined || nach === undefined) return null;
  return { faktor: new Dez(reihe.get(nach)!).div(q), von: quelle, nach, ersatz: nach !== ziel };
}
