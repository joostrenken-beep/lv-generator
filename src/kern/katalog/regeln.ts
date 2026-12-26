import { parseDocument } from 'yaml';

export interface Suchwort { muster: RegExp; laenge: number }
export interface Regeln {
  status: string;
  bereiche: { name: string; worte: Suchwort[] }[];
  merkmale: { name: string; werte: { name: string; worte: Suchwort[] }[] }[];
  einheiten: Map<string, string>;
  auswertung: { mindestwerte: number; ausreisserFaktor: number; mengenFaktor: number; aehnlichkeit: number };
}

export class RegelFehler extends Error {}

const istTabelle = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function suchwort(roh: unknown, wo: string): Suchwort {
  if (typeof roh !== 'string' || !roh.replace('=', '').trim()) throw new RegelFehler(`${wo}: Suchwörter müssen Text sein, gefunden wurde „${String(roh)}“.`);
  const ganz = roh.startsWith('='), wort = roh.slice(ganz ? 1 : 0).trim();
  // Jedes Leerzeichen erlaubt auch Kommas oder Zeilenumbrüche dazwischen.
  const kern = wort.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s,]+');
  return { muster: new RegExp(ganz ? `(?<![\\p{L}\\d-])${kern}(?![\\p{L}\\d-])` : kern, 'iu'), laenge: wort.length };
}

/** Liest und prüft die Regeldatei. Fehler nennen die Stelle in Klartext. */
export function leseRegeln(yaml: string): Regeln {
  const doc = parseDocument(yaml);
  const f = doc.errors[0];
  if (f) throw new RegelFehler(`Die Regeldatei hat in Zeile ${f.linePos?.[0].line ?? '?'} einen Schreibfehler.`);
  const d: unknown = doc.toJS();
  if (!istTabelle(d)) throw new RegelFehler('Die Regeldatei ist leer.');
  const tabelle = (x: unknown, wo: string) => { if (!istTabelle(x)) throw new RegelFehler(`Der Abschnitt „${wo}“ fehlt oder ist falsch aufgebaut.`); return Object.entries(x); };
  const liste = (x: unknown, wo: string) => { if (!Array.isArray(x)) throw new RegelFehler(`„${wo}“ braucht eine Liste in eckigen Klammern.`); return x as unknown[]; };
  const worte = (x: unknown, wo: string) => liste(x, wo).map((w) => suchwort(w, wo));
  const a = Object.fromEntries(tabelle(d.auswertung, 'auswertung'));
  const zahl = (k: string, min: number, max: number) => {
    const w = a[k];
    if (typeof w !== 'number' || w < min || w > max) throw new RegelFehler(`auswertung → ${k}: Erwartet wird eine Zahl von ${min} bis ${max}.`);
    return w;
  };
  return {
    status: String(d.status ?? 'fachlich zu prüfen'),
    bereiche: tabelle(d.leistungsbereiche, 'leistungsbereiche').map(([name, w]) => ({ name, worte: worte(w, name) })),
    merkmale: tabelle(d.merkmale, 'merkmale').map(([name, w]) => ({ name, werte: tabelle(w, name).map(([n, x]) => ({ name: n, worte: worte(x, n) })) })),
    einheiten: new Map(tabelle(d.einheiten, 'einheiten').flatMap(([name, w]) => liste(w, name).map((x) => [einheitSchluessel(String(x)), name] as const))),
    auswertung: { mindestwerte: zahl('mindestwerte', 1, 100), ausreisserFaktor: zahl('ausreisser_faktor', 1.01, 100), mengenFaktor: zahl('mengen_faktor', 1.01, 1000), aehnlichkeit: zahl('aehnlichkeit', 0.3, 1) },
  };
}

export const einheitSchluessel = (e: string): string => e.toLowerCase().replace(/[\s.]/g, '');
