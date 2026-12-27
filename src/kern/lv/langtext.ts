import { parseDocument } from 'yaml';
import { RegelFehler } from '../katalog/regeln.ts';
import type { Bedarf } from './berechnung.ts';
import type { Antworten, Frage } from './fragen.ts';
import type { Leistung } from './regelwerk.ts';

/** Leistung → Vorlage aus regeln/langtexte.yaml */
export type Langtexte = Map<string, string>;
const MERKMALE = ['Nennweite', 'Werkstoff', 'Verbauart', 'Tiefenstufe', 'Profil', 'Linerart'];
const PLATZ = /\{([^}]*)\}/g;

export const platzhalter = (fragen: Frage[]): { name: string; text: string }[] => [...MERKMALE.map((name) => ({ name, text: `${name} der Position` })), ...fragen.map((q) => ({ name: q.id, text: q.text }))];

/** Beschreibt den ersten Fehler einer Vorlage oder gibt null zurück. */
export function vorlagenfehler(t: string, fragen: Frage[]): string | null {
  const bekannt = new Set(platzhalter(fragen).map((x) => x.name)), fremd = [...t.matchAll(PLATZ)].find((m) => !bekannt.has(m[1]!));
  if (fremd) return `Den Platzhalter „${fremd[1]}“ gibt es nicht.`;
  return /[{}]/.test(t.replace(PLATZ, '')) ? 'Eine geschweifte Klammer ist nicht geschlossen.' : null;
}

export function leseLangtexte(yaml: string, leistungen: Leistung[], fragen: Frage[]): Langtexte {
  const d = parseDocument(yaml), f = d.errors[0];
  if (f) throw new RegelFehler(`langtexte.yaml: Schreibfehler in Zeile ${f.linePos?.[0].line ?? '?'}.`);
  const texte: Langtexte = new Map();
  for (const [k, t] of Object.entries((d.toJS() as { texte: Record<string, unknown> }).texte)) {
    if (!leistungen.some((l) => l.id === k)) throw new RegelFehler(`langtexte.yaml: Die Leistung „${k}“ gibt es nicht.`);
    if (typeof t !== 'string' || !t.trim()) throw new RegelFehler(`langtexte.yaml, ${k}: Der Text fehlt.`);
    const e = vorlagenfehler(t, fragen);
    if (e) throw new RegelFehler(`langtexte.yaml, ${k}: ${e}`);
    texte.set(k, t.trim());
  }
  return texte;
}

/** Kurztext einer automatisch erstellten Position. */
export function erzeugeKurztext({ leistung, merkmale: m }: Bedarf): string {
  const zusatz = [m.Werkstoff, m.Nennweite, m.Profil, m.Verbauart, m.Linerart, m.Wanddicke && `Wanddicke ${m.Wanddicke}`, m.Tiefenstufe && `Tiefe ${m.Tiefenstufe}`].filter(Boolean).join(', ');
  return [leistung.text, zusatz].filter(Boolean).join(', ');
}

/** Langtext aus der Vorlage. Zeilen, zu denen ein Wert noch unbekannt ist, entfallen. Nichts wird geraten. */
export function erzeugeLangtext(b: Bedarf, antworten: Antworten, vorlagen: Langtexte): string {
  const wert = (n: string): string => {
    if (MERKMALE.includes(n)) return b.merkmale[n] ?? '';
    const w = antworten[n];
    return Array.isArray(w) ? w.join(', ') : typeof w !== 'string' ? '' : /^\d+\.\d+$/.test(w) ? w.replace('.', ',') : w;
  };
  return (vorlagen.get(b.leistung.id) ?? '').trim().split('\n')
    .filter((z) => [...z.matchAll(PLATZ)].every((m) => wert(m[1]!)))
    .map((z) => z.replace(PLATZ, (_, n: string) => wert(n)).trim()).join('\n');
}
