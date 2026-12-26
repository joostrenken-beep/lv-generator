/** null = ausdrücklich „noch unbekannt“, fehlend = noch nicht beantwortet */
export type Antwort = string | string[] | null;
export type Antworten = Record<string, Antwort>;
export type Bedingung = Record<string, string[]>;
export interface Frage { id: string; text: string; typ: 'text' | 'zahl' | 'auswahl' | 'mehrfach'; optionen: string[]; einheit: string; hilfe: string; annahme: string | null; wenn: Bedingung | null; abschnitt: string }

export type Lage = 'ja' | 'nein' | 'offen';
/** Alle Bedingungen müssen zutreffen. Unbekannte Antworten ergeben „offen“, sofern keine andere Bedingung schon verneint. */
export function pruefe(b: Bedingung | null, a: Antworten, zusatz: Record<string, Lage> = {}): Lage {
  let lage: Lage = 'ja';
  for (const [k, soll] of Object.entries(b ?? {})) {
    const w = a[k];
    const l: Lage = k in zusatz ? zusatz[k]! : w === undefined || w === null || w === '' ? 'offen'
      : soll.includes('vorhanden') ? (Array.isArray(w) ? w.length > 0 : w !== '0') ? 'ja' : 'nein'
      : (Array.isArray(w) ? w : [w]).some((x) => soll.includes(x)) ? 'ja' : 'nein';
    if (l === 'nein') return 'nein';
    if (l === 'offen') lage = 'offen';
  }
  return lage;
}

/** Nur Fragen, die zu den bisherigen Antworten passen. */
export const passendeFragen = (r: { fragen: Frage[] }, a: Antworten): Frage[] => {
  const aus: Frage[] = [], gueltig: Antworten = {};
  for (const q of r.fragen) if (pruefe(q.wenn, gueltig) === 'ja') { aus.push(q); if (q.id in a) gueltig[q.id] = a[q.id]!; }
  return aus;
};
