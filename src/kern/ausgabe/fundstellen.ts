/** Muster, die Prüfbericht und Copilot-Brücke gemeinsam nutzen. */
const RECHTSFORM = /[\s,]+(gmbh\s*&\s*co\.?\s*kg|gmbh|mbh|ag|kg|ohg|gbr|ug|se|e\.\s?k\.|e\.\s?g\.|eg)(?=\s|,|$)/gi;
const BETRAG = String.raw`\d[\d.]*(?:,\d{1,2})?\s*(?:€|EUR(?![\p{L}])|Euro(?![\p{L}]))|(?:€|EUR)\s*\d[\d.]*(?:,\d{1,2})?`;
export const betrag = (flags = 'iu') => new RegExp(BETRAG, flags);

/** Suchmuster für einen Namen als ganzes Wort, unabhängig von Groß- und Kleinschreibung und Leerraum. */
export const namensmuster = (name: string): string => `(?<![\\p{L}\\p{N}])${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`;
export const enthaelt = (text: string, name: string) => new RegExp(namensmuster(name), 'iu').test(text);

/** Auch ohne Rechtsform suchen, aber nur bei mehrteiligen Namen, sonst träfe „Tiefbau GmbH“ jedes „Tiefbau“. */
export function namensformen(n: string): string[] {
  const kurz = n.replace(RECHTSFORM, '').trim();
  return [...new Set([n.trim(), ...(kurz.includes(' ') ? [kurz] : [])])].filter((x) => x.length >= 3);
}

const NORM = new RegExp([
  String.raw`(?:DIN|EN|ISO|VDI|VDE)(?:[ /-](?:EN|ISO|VDE|SPEC|CEN|TS|V))*[ -]?\d{2,}(?:-\d+)*(?::\d{4}(?:-\d{2})?)?`,
  String.raw`(?:DWA|ATV(?:-DVWK)?|DVWK|DVGW)[ -]?(?:Arbeitsblatt |Merkblatt )?[AMGW][ -]?\d{2,}(?:-\d+)*`,
  String.raw`ZTV(?:[ -]?\p{Lu}[\p{L}]*(?:-\p{Lu}\p{L}*)*)?(?:[ -]\d{2,4}(?:\/\d{2})?)?`,
  String.raw`(?:TL|TP) \p{Lu}\p{L}*(?:-\p{Lu}\p{L}*)*(?:[ -]\d{2,4}(?:\/\d{2})?)?`,
  String.raw`(?:RStO|RSA|RAS|VOB)(?:[ /-]\p{Lu})?(?:[ -]\d{2,4})?`,
].map((x) => `(?<![\\p{L}\\p{N}])(?:${x})(?![\\p{L}\\p{N}])`).join('|'), 'gu');
/** Verweise auf Normen und Regelwerke, so wie sie im Text stehen. */
export const normverweise = (t: string): string[] => [...new Set((t.match(NORM) ?? []).map((x) => x.replace(/\s+/g, ' ')))];
export const ohneNormen = (t: string): string => t.replace(NORM, ' ');

const MONAT = 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember';
const DATUM = new RegExp(`(?<![\\d.])\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?(?:19|20)\\d{2}(?!\\d)|(?:${MONAT})\\s+(?:19|20)\\d{2}|(?<![\\p{L}\\p{N}])(?:im Jahr|Jahr|in|Stand|bis Ende|ab)\\s+20\\d{2}(?![\\p{N}])`, 'gu');
export const daten = (t: string): string[] => [...new Set(ohneNormen(t).match(DATUM) ?? [])];

const NUMMER = /(?<!\p{L})(?:Projekt|Vergabe|Auftrags|Maßnahmen|Bau|LV)[-\s]?(?:Nr\.?|Nummer)\s*:?\s*[\p{L}\d./_-]*\d[\p{L}\d/_-]*/giu;
export const projektnummern = (t: string): string[] => [...new Set(t.match(NUMMER) ?? [])];

const STRASSE = /(?<!\p{L})\p{Lu}[\p{L}-]*(?:straße|strasse|gasse|allee|str\.)(?!\p{L})|(?<!\p{L})\p{Lu}[\p{L}-]*(?:-|\s)(?:Straße|Str\.)(?!\p{L})/gu;
export const strassen = (t: string, ausnahmen: string[]): string[] => {
  const aus = new Set(ausnahmen.map((x) => x.toLowerCase()));
  return [...new Set(t.match(STRASSE) ?? [])].filter((s) => !aus.has(s.toLowerCase()) && !/^(?:Der|Die|Das|Den|Eine[rn]?|Zur|Jede[rn]?|Ganze[rn]?)\s/.test(s));
};

/** Benannte Produkte, zum Beispiel „Fabrikat Musterrohr“. Felder für den Bieter zählen nicht. */
export const produktangaben = (t: string, woerter: string[]): string[] =>
  [...new Set(t.match(new RegExp(`(?<!\\p{L})(?:${woerter.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*:?[ \\t]*[„"]?\\p{Lu}[\\p{L}\\d-]+|[\\p{L}\\d-]+\\s?[®™]`, 'gu')) ?? [])];

/** Stelle, die der Ingenieur noch ergänzen muss, oder ein nicht ersetzter Platzhalter der Copilot-Brücke */
export const OFFENE_STELLE = /\[(?:prüfen\b[^\]]*|(?:BIETER|PROJEKT|ORT|STRASSE|AUFTRAGGEBER|PERSON|KONTAKT|BETRAG|NUMMER|BEGRIFF)_\d+)\]/gu;
