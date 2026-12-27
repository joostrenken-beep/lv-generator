import { type LvPosition, nummeriere, type Stand } from '../lv/stand.ts';

/** Angaben, die nur für die Ausgabe gebraucht werden. */
export interface Ausgabeangaben { nummer: string; auftraggeber: string; strasse: string; plz: string; sitz: string; vorbemerkungen: string; /** Umsatzsteuer in Prozent, nur für die interne Excel-Datei */ ust: string; /** Vorbemerkungen enthalten Text von Copilot, nur intern */ kiVorbemerkungen?: boolean }
export const ANGABEN_LEER: Ausgabeangaben = { nummer: '', auftraggeber: '', strasse: '', plz: '', sitz: '', vorbemerkungen: '', ust: '19' };

/**
 * Datenstand für X83, Word und PDF. Er hat bewusst keine Felder für Preise, Bieter, Herkunft oder
 * interne Markierungen. Die Schreiber für die Ausschreibung bekommen nur dieses Modell.
 */
export interface AusschreibungsPosition { oz: string; nr: string; kurztext: string; langtext: string; /** kanonischer Text (Punkt als Dezimalzeichen), damit das Modell den Hintergrundprozess verlassen kann */ menge: string; einheit: string }
export interface AusschreibungsTitel { oz: string; nr: string; name: string; positionen: AusschreibungsPosition[] }
export interface AusschreibungsLos { oz: string; nr: string; name: string; titel: AusschreibungsTitel[] }
export interface AusschreibungsLv {
  bezeichnung: string; nummer: string; ort: string; auftraggeber: string; /** Anschrift des Auftraggebers */ strasse: string; plz: string; sitz: string; /** JJJJ-MM-TT */ datum: string; vorbemerkungen: string;
  /** Ohne Lose ein einziger Eintrag mit leerer Nummer */
  lose: AusschreibungsLos[];
}

/** Einheitliche Textform für alle Ausgaben, gleich der Form nach dem GAEB-Import. */
export const bereinige = (t: string): string =>
  // eslint-disable-next-line no-control-regex
  t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').split('\n').map((z) => z.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const zeile = (t: string) => bereinige(t).replace(/\n+/g, ' ');

/** Position mit der OZ, die in allen Ausgaben gilt. */
export const mitOz = (s: Stand): { oz: string; p: LvPosition }[] => nummeriere(s.lv?.titel ?? []).flatMap((t) => t.positionen);

export function baueAusschreibung(name: string, s: Stand, datum: string): AusschreibungsLv {
  const a = { ...ANGABEN_LEER, ...s.ausgabe }, ort = s.antworten.ort, lose: AusschreibungsLos[] = [];
  const titel = nummeriere(s.lv?.titel ?? []), mitLos = titel.some((t) => t.los);
  for (const t of titel) {
    const teile = t.oz.split('.'), losNr = mitLos ? teile[0]! : '';
    let l = lose.at(-1);
    if (l?.nr !== losNr) lose.push(l = { oz: losNr, nr: losNr, name: mitLos ? zeile(t.los) || 'Ohne Loszuordnung' : '', titel: [] });
    l.titel.push({
      oz: t.oz, nr: teile.at(-1)!, name: zeile(t.titel.name),
      positionen: t.positionen.map(({ oz, p }) => ({ oz, nr: oz.split('.').at(-1)!, kurztext: zeile(p.kurztext), langtext: nummeriereFelder(bereinige(p.langtext)), menge: p.menge ?? '0', einheit: zeile(p.einheit) })),
    });
  }
  return { bezeichnung: zeile(name), nummer: zeile(a.nummer), ort: typeof ort === 'string' ? zeile(ort) : '', auftraggeber: zeile(a.auftraggeber), strasse: zeile(a.strasse), plz: zeile(a.plz), sitz: zeile(a.sitz), datum, vorbemerkungen: bereinige(a.vorbemerkungen), lose };
}

export const alleTitel = (lv: AusschreibungsLv) => lv.lose.flatMap((l) => l.titel);
export const allePositionen = (lv: AusschreibungsLv) => alleTitel(lv).flatMap((t) => t.positionen);

/** „[Bieterangabe a]“ im Text steht für ein Feld, das der Bieter ausfüllt. */
export const BIETERFELD = /\[Bieterangabe ([^\]]+)\]/g;
/** Das GAEB-Schema erlaubt als Kennung eines Bieterfelds nur ganze Zahlen. Darum je Position fortlaufend ab 1. */
export const nummeriereFelder = (t: string): string => { let n = 0; return t.replace(BIETERFELD, () => `[Bieterangabe ${++n}]`); };
export const mitLeerfeld = (t: string): string => t.replace(BIETERFELD, '______________________________');

/** Auftraggeber mit Anschrift in einer Zeile, für das Deckblatt. */
export const auftraggeberZeile = (lv: AusschreibungsLv): string => [lv.auftraggeber, lv.strasse, `${lv.plz} ${lv.sitz}`.trim()].filter(Boolean).join(', ');

/** Namenszeilen für die X83 (höchstens 4 zu je 40 Zeichen). Leer, wenn die Anschrift für das GAEB-Schema unvollständig oder zu lang ist. */
export function namenszeilen(lv: AusschreibungsLv): string[] {
  if (!lv.auftraggeber || !lv.strasse || !lv.plz || !lv.sitz || lv.strasse.length > 40 || lv.sitz.length > 40 || lv.plz.length > 20) return [];
  const aus: string[] = [];
  for (const w of lv.auftraggeber.split(' ')) { const v = aus.at(-1); if (v !== undefined && `${v} ${w}`.length <= 40) aus[aus.length - 1] = `${v} ${w}`; else aus.push(w); }
  return aus.length > 4 || aus.some((z) => z.length > 40) ? [] : aus;
}

export const dateiname = (t: string): string => bereinige(t).replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'LV';
export const datumDeutsch = (d: string): string => d.split('-').reverse().join('.');
