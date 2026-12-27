import { alsText, leseDeutscheZahl } from '../zahl.ts';
import type { Haltung } from './stand.ts';

export type Spalte = Exclude<keyof Haltung, 'id'>;
const ANZAHLEN: Spalte[] = ['anschluesse', 'stillgelegt', 'kurzliner', 'manschetten', 'roboter'];
/** Prüft eine Zahl aus Eingabe oder Datei. Rückgabe: kanonischer Text, leer oder Fehlertext. */
export function pruefeZahl(feld: Spalte, s: string): { wert: string } | { fehler: string } {
  if (!s.trim()) return { wert: '' };
  const z = leseDeutscheZahl(s);
  if (!z) return { fehler: `„${s.trim()}“ ist keine Zahl (Schreibweise 45,50)` };
  const anzahl = ANZAHLEN.includes(feld), ganz = anzahl || feld === 'dn';
  if (z.lt(0) || (z.isZero() && !anzahl)) return { fehler: 'Der Wert muss größer als 0 sein' };
  if (ganz && !z.isInteger()) return { fehler: 'Hier wird eine ganze Zahl erwartet' };
  if (feld.startsWith('tiefe') && z.gt(20)) return { fehler: 'Die Tiefe liegt über 20 m. Bitte in Metern angeben' };
  if (feld === 'dn' && (z.lt(50) || z.gt(4000))) return { fehler: 'Die Nennweite muss zwischen 50 und 4000 mm liegen' };
  return { wert: alsText(z)! };
}
