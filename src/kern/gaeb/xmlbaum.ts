import { ParseOption, XmlDocument, XmlElement, XmlLibError, XmlText, XmlCData } from 'libxml2-wasm';
import { ImportFehler } from '../typen.ts';

/** Schlanker, unveränderlicher XML-Baum ohne Bindung an den WebAssembly-Speicher. */
export interface Knoten {
  name: string;
  ns: string;
  attr: Record<string, string>;
  inhalt: (Knoten | string)[];
  zeile: number;
}

function kopiere(el: XmlElement): Knoten {
  const attr: Record<string, string> = {};
  for (const a of el.attrs) attr[a.name] = a.value;
  const inhalt: (Knoten | string)[] = [];
  for (let k = el.firstChild; k; k = k.next) {
    if (k instanceof XmlElement) inhalt.push(kopiere(k));
    else if (k instanceof XmlText || k instanceof XmlCData) inhalt.push(k.content);
  }
  return { name: el.name, ns: el.namespaceUri, attr, inhalt, zeile: el.line };
}

export function leseXml(bytes: Uint8Array): Knoten {
  let doc: XmlDocument;
  try {
    doc = XmlDocument.fromBuffer(bytes, {
      // Kein Netzzugriff, keine externen Entitäten, große eingebettete Bilder erlaubt.
      option: ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_NO_XXE | ParseOption.XML_PARSE_HUGE | ParseOption.XML_PARSE_BIG_LINES,
    });
  } catch (e) {
    const zeile = e instanceof XmlLibError ? e.details[0]?.line : undefined;
    throw new ImportFehler('xml-defekt', `Die Datei ist kein gültiges XML${zeile ? ` (Fehler in Zeile ${zeile})` : ''}. Sie ist vermutlich beschädigt oder unvollständig übertragen worden.`, zeile);
  }
  try {
    if (doc.dtd) throw new ImportFehler('xml-dtd', 'Die Datei enthält eine Dokumenttyp-Definition (DOCTYPE). Das ist in GAEB-Dateien nicht vorgesehen und wird aus Sicherheitsgründen abgelehnt.');
    return kopiere(doc.root);
  } finally {
    doc.dispose();
  }
}

export const elemente = (k: Knoten): Knoten[] => k.inhalt.filter((x): x is Knoten => typeof x !== 'string');
export const kinder = (k: Knoten | undefined, name: string): Knoten[] => (k ? elemente(k).filter((x) => x.name === name) : []);
/** Folgt einem Pfad direkter Kinder, jeweils dem ersten Treffer. */
export function kind(k: Knoten | undefined, ...pfad: string[]): Knoten | undefined {
  let akt = k;
  for (const name of pfad) akt = kinder(akt, name)[0];
  return akt;
}
export function rohtext(k: Knoten | undefined): string {
  return k ? k.inhalt.map((x) => (typeof x === 'string' ? x : rohtext(x))).join('') : '';
}
export const wert = (k: Knoten | undefined, ...pfad: string[]): string => rohtext(kind(k, ...pfad)).trim();
