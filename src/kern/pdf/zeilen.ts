/** Textstück aus dem PDF. Koordinaten in Punkt, y von oben zur Grundlinie. */
export interface Textstueck { text: string; x: number; y: number; breite: number; hoehe: number; schrift: string }
export interface PdfSeite { breite: number; hoehe: number; stuecke: Textstueck[]; bilder?: boolean }

export interface Segment { text: string; x: number; x2: number }
export interface Zeile { seite: number; y: number; hoehe: number; schrift: string; segmente: Segment[]; text: string }

/** Fügt Textstücke zu Zeilen zusammen. Große Lücken trennen Segmente (Spalten). */
export function bildeZeilen(s: PdfSeite, seite: number): Zeile[] {
  // Manche Programme schreiben ganze Tabellenzeilen als ein Stück mit vielen Leerzeichen.
  const stuecke = s.stuecke.flatMap((t) => {
    if (!/\S {3,}\S/.test(t.text)) return [t];
    const je = t.breite / t.text.length;
    return [...t.text.matchAll(/\S+(?: {1,2}\S+)*/g)].map((m) => ({ ...t, text: m[0], x: t.x + m.index * je, breite: m[0].length * je }));
  }).filter((t) => t.text.trim() !== '' && t.hoehe > 0);

  stuecke.sort((a, b) => a.y - b.y || a.x - b.x);
  const gruppen: Textstueck[][] = [];
  for (const t of stuecke) {
    const g = gruppen.at(-1);
    // Bezug ist das erste Stück der Zeile; Hochgestelltes (m²) liegt noch in der Toleranz.
    if (g && Math.abs(t.y - g[0]!.y) <= Math.max(t.hoehe, g[0]!.hoehe) * 0.45) g.push(t);
    else gruppen.push([t]);
  }
  return gruppen.map((g) => {
    g.sort((a, b) => a.x - b.x);
    const hoehe = Math.max(...g.map((t) => t.hoehe));
    const segmente: Segment[] = [];
    for (const t of g) {
      const l = segmente.at(-1);
      const luecke = l ? t.x - l.x2 : Infinity;
      if (!l || luecke > hoehe * 1.3) segmente.push({ text: t.text, x: t.x, x2: t.x + t.breite });
      else {
        l.text += (luecke > hoehe * 0.14 && !/\s$/.test(l.text) && !/^\s/.test(t.text) ? ' ' : '') + t.text;
        l.x2 = Math.max(l.x2, t.x + t.breite);
      }
    }
    for (const x of segmente) x.text = x.text.replace(/\s+/g, ' ').trim();
    const laengste = g.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    return { seite, y: g[0]!.y, hoehe, schrift: laengste.schrift, segmente, text: segmente.map((x) => x.text).join(' ') };
  });
}

const SEITENZAHL = /^(seite|blatt)\s*:?\s*\d+(\s*(von|\/)\s*\d+)?$|^-?\s*\d+\s*(von|\/)\s*\d+\s*-?$/i;
const SPALTENWORT = /^(oz|pos\.?(-?nr\.?)?|position|ordnungszahl|leistungsbeschreibung|kurztext|bezeichnung|text|menge|einheit|eh|me|mengeneinheit|einheitspreis|einh\.-?preis|e\.?-?preis|ep|gesamtpreis|gesamtbetrag|g\.?-?preis|gp|gesamt|betrag|in|eur|euro|€|\(eur\)|\[eur\]|\/|netto|nr\.?|art)$/i;
export const UEBERTRAG = /^(übertrag|uebertrag|zwischensumme|seitensumme|summe seite|vortrag)\b(?=\s*:?\s*(EUR|€)?\s*$|.*(\d,\d{2}|[._…]{3,})\s*(EUR|€)?\s*$)/i;

export interface Bereinigt {
  zeilen: Zeile[]; uebertraege: number;
  /** Entfernte Kopf-, Fuß- und Überschriftszeilen (je Wortlaut einmal), zur Kontrolle durch den Nutzer */
  entfernt: string[];
}

/** Entfernt Kopf- und Fußzeilen, Spaltenüberschriften, Seitenzahlen und Überträge. */
export function bereinige(seiten: PdfSeite[]): Bereinigt {
  const je = seiten.map((s, i) => bildeZeilen(s, i + 1));
  const muster = (z: Zeile) => (/^\d+\s?\.\s?\d/.test(z.text) ? z.text : z.text.replace(/\d+/g, '#'));
  const technisch = (z: Zeile) => {
    const worte = z.text.split(/\s+/);
    return UEBERTRAG.test(z.text) || SEITENZAHL.test(z.text) || (worte.length >= 2 && worte.every((w) => SPALTENWORT.test(w)));
  };

  // Auf wie vielen Seiten steht die Zeile an derselben Stelle?
  const vorkommen = new Map<string, Set<number>>();
  const schluessel = (z: Zeile, d = 0) => `${Math.round(z.y / 3) + d}|${muster(z)}`;
  for (const z of je.flat()) vorkommen.set(schluessel(z), (vorkommen.get(schluessel(z)) ?? new Set()).add(z.seite));
  const n = seiten.length, noetig = n <= 3 ? 2 : Math.ceil(n * 0.7);
  const gesamt = new Map<string, number>();
  for (const z of je.flat()) gesamt.set(muster(z), (gesamt.get(muster(z)) ?? 0) + 1);
  // Steht derselbe Wortlaut häufig auch an anderer Stelle, ist er LV-Text und keine Kopfzeile.
  const wiederholt = (z: Zeile) => {
    const hier = new Set([-1, 0, 1].flatMap((d) => [...(vorkommen.get(schluessel(z, d)) ?? [])])).size;
    return hier >= noetig && gesamt.get(muster(z))! - hier <= Math.max(1, hier * 0.3);
  };

  // Nur zusammenhängend vom Seitenrand nach innen: Eine gleichlautende Zeile mitten im Text ist keine Kopfzeile.
  const rand = new Set<Zeile>();
  for (const [i, zs] of je.entries()) {
    const h = seiten[i]!.hoehe;
    for (const [folge, erlaubt] of [[zs, (z: Zeile) => z.y < h * 0.3], [[...zs].reverse(), (z: Zeile) => z.y > h * 0.8]] as const)
      for (const z of folge) {
        if (!erlaubt(z) || !(wiederholt(z) || technisch(z))) break;
        rand.add(z);
      }
  }

  let uebertraege = 0;
  const entfernt = new Set<string>(), gesehen = new Set<string>();
  const zeilen = je.flat().filter((z) => {
    if (UEBERTRAG.test(z.text)) { uebertraege++; return false; }
    if (!technisch(z) && !rand.has(z)) return true;
    // Ein mitgeführter Titel („01.02 Erdarbeiten“) bleibt beim ersten Mal erhalten.
    if (rand.has(z) && /^\d+\s?\.\s?\d/.test(z.text) && !SEITENZAHL.test(z.text) && !gesehen.has(z.text)) { gesehen.add(z.text); return true; }
    entfernt.add(muster(z));
    return false;
  });
  return { zeilen, entfernt: [...entfernt], uebertraege };
}
