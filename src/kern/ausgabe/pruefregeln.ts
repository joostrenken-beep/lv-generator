import { parseDocument } from 'yaml';
import { RegelFehler } from '../katalog/regeln.ts';
import type { Bedingung, Frage } from '../lv/fragen.ts';
import { VERFAHREN } from '../lv/stand.ts';

export interface Pruefregeln {
  tiefensprung: number; widersprueche: { wenn: Bedingung; ohne: Bedingung | null; text: string }[];
  antworten: { frage: string; antwort: string; suche: string[] }[]; keineStrassennamen: string[]; produktwoerter: string[];
}

type T = Record<string, unknown>;
const text = (x: unknown) => (x === true ? 'ja' : x === false ? 'nein' : String(x ?? ''));
const liste = (x: unknown) => (Array.isArray(x) ? x : [x]).map(text);

export function lesePruefregeln(yaml: string, fragen: Frage[]): Pruefregeln {
  const d = parseDocument(yaml), f = d.errors[0];
  if (f) throw new RegelFehler(`pruefung.yaml: Schreibfehler in Zeile ${f.linePos?.[0].line ?? '?'}.`);
  const y = d.toJS() as T, optionen = new Map<string, readonly string[]>([...fragen.map((q) => [q.id, q.optionen] as const), ['verfahren', VERFAHREN]]);
  const pruefe = (k: string, w: string[]) => {
    const o = optionen.get(k);
    if (!o) throw new RegelFehler(`pruefung.yaml: Die Frage „${k}“ gibt es nicht.`);
    const falsch = w.find((x) => !o.includes(x));
    if (falsch) throw new RegelFehler(`pruefung.yaml: „${falsch}“ ist keine Antwort auf die Frage „${k}“.`);
  };
  // Ein vergessenes Anführungszeichen vor einem Komma ergäbe still einen abgeschnittenen Text.
  const nur = (x: T, ...felder: string[]): T => { const k = Object.keys(x).find((y) => !felder.includes(y)); if (k) throw new RegelFehler(`pruefung.yaml: Unbekannte Angabe „${k}“. Texte mit Komma brauchen Anführungszeichen.`); return x; };
  const bedingung = (x: unknown): Bedingung => Object.fromEntries(Object.entries((x ?? {}) as T).map(([k, v]) => { const w = liste(v); pruefe(k, w); return [k, w]; }));
  return {
    tiefensprung: Number(y.tiefensprung), keineStrassennamen: liste(y.keine_strassennamen), produktwoerter: liste(y.produktwoerter),
    widersprueche: (y.widersprueche as T[]).map((w) => nur(w, 'wenn', 'ohne', 'text')).map((w) => ({ wenn: bedingung(w.wenn), ohne: w.ohne ? bedingung(w.ohne) : null, text: text(w.text) })),
    antworten: (y.antworten as T[]).map((a) => nur(a, 'frage', 'antwort', 'suche')).map((a) => { pruefe(text(a.frage), [text(a.antwort)]); return { frage: text(a.frage), antwort: text(a.antwort), suche: liste(a.suche).map((s) => s.toLowerCase()) }; }),
  };
}
