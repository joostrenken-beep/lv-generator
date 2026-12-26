import { Decimal } from 'decimal.js';

// Eigene Instanz: genug Stellen für LV-Summen, kaufmännische Rundung.
export const Dez = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dez = Decimal;

/** Liest eine Zahl in GAEB-Schreibweise (Punkt als Dezimalzeichen). Ungültiges ergibt null. */
export function leseGaebZahl(text: string | null | undefined): Dez | null {
  const t = (text ?? '').trim();
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t) ? new Dez(t) : null;
}

export const rundeGeld = (d: Dez): Dez => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Kanonische Textform für die Datenbank: ohne Exponent, ohne überflüssige Nullen. */
export const alsText = (d: Dez | null): string | null => (d === null ? null : d.toFixed());

function gruppiere(fest: string): string {
  const [ganz = '0', bruch] = fest.replace('-', '').split('.');
  const mitPunkt = ganz.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const minus = fest.startsWith('-') && /[1-9]/.test(fest) ? '-' : '';
  return minus + mitPunkt + (bruch ? ',' + bruch : '');
}

/** 1.234,56 € – weitere Nachkommastellen (z. B. EP mit drei Stellen) bleiben sichtbar. */
export function euro(d: Dez | null): string {
  return d === null ? '–' : gruppiere(d.toFixed(Math.max(2, d.decimalPlaces()))) + ' €';
}

/** Mengen mit mindestens zwei, sonst so vielen Stellen wie vorhanden. */
export function menge(d: Dez | null): string {
  return d === null ? '–' : gruppiere(d.toFixed(Math.max(2, d.decimalPlaces())));
}

/** Deutsche Schreibweise: Punkt nur als Tausendertrennung, Komma als Dezimalzeichen. Ungültiges ergibt null. */
export function leseDeutscheZahl(text: string | null | undefined): Dez | null {
  const t = (text ?? '').replace(/[\s€]|EUR/g, '');
  return /^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(t) ? new Dez(t.replace(/\./g, '').replace(',', '.')) : null;
}

/** Für Eingabefelder: deutsche Schreibweise ohne Einheit und ohne erzwungene Nachkommastellen. */
export const alsEingabe = (s: string | null): string => (s === null ? '' : gruppiere(s));
