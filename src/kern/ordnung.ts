import { flach, type LvDokument } from './typen.ts';

/** Doppelte OZ, fehlende Positionen, Alternativen ohne Grundposition. */
export function pruefeOrdnung(dok: LvDokument): void {
  const alle = [...flach(dok.gliederung)].map((f) => f.position);
  if (alle.length === 0) dok.meldungen.push({ schwere: 'fehler', code: 'keine-positionen', text: 'Das Leistungsverzeichnis enthält keine Positionen.' });
  const gesehen = new Set<string>();
  for (const p of alle) {
    const s = ozSchluessel(p.oz);
    if (gesehen.has(s)) dok.meldungen.push({ schwere: 'fehler', code: 'oz-doppelt', text: 'Die Ordnungszahl kommt mehrfach vor.', oz: p.oz, zeile: p.zeile });
    gesehen.add(s);
  }
  const gruppen = new Set(alle.filter((p) => p.art === 'grund').map((p) => p.grundgruppe));
  for (const p of alle)
    if (p.art === 'alternativ' && !gruppen.has(p.grundgruppe))
      dok.meldungen.push({ schwere: 'warnung', code: 'grund-fehlt', text: 'Zur Alternativposition gibt es keine Grundposition.', oz: p.oz, zeile: p.zeile });
}

/** Vergleichsform der OZ: Leerzeichen und führende Nullen je Stelle zählen nicht. */
export const ozSchluessel = (oz: string): string =>
  oz.split('.').map((t) => t.trim().toUpperCase().replace(/^0+(?=.)/, '')).join('.');
