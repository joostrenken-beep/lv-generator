import { unzipSync } from 'fflate';
import { ParseOption, xmlCleanupInputProvider, XmlBufferInputProvider, XmlDocument, XmlLibError, xmlRegisterInputProvider, XsdValidator } from 'libxml2-wasm';

export interface SchemaDatei { name: string; inhalt: Uint8Array }
export interface SchemaErgebnis {
  status: 'gueltig' | 'ungueltig' | 'kein-schema' | 'schema-defekt';
  schema?: string;
  fehler: { zeile?: number; text: string }[];
}

/** gaeb.de bietet die Schemata nur als ZIP an. Übernimmt daraus die .xsd-Dateien, andere Dateien bleiben unverändert. */
export function entpackeSchemata(dateien: SchemaDatei[]): SchemaDatei[] {
  return dateien.flatMap((d) => (!/\.zip$/i.test(d.name) ? [d]
    : Object.entries(unzipSync(d.inhalt, { filter: (f) => /\.xsd$/i.test(f.name) && f.originalSize < 10_000_000 })).map(([n, inhalt]) => ({ name: n.split(/[\\/]/).at(-1)!, inhalt }))));
}

/** Offizielle Dateinamen: GAEB_DA_XML_83_3.3_2021-05.xsd, dazu GAEB_DA_XML_Lib_… */
export function waehleSchema(dateien: SchemaDatei[], phase: string, version: string): SchemaDatei | undefined {
  const v = version.replace('.', '\\.');
  const suche = (muster: string) => dateien.filter((d) => new RegExp(muster, 'i').test(d.name)).sort((a, b) => b.name.localeCompare(a.name))[0];
  // In Version 3.1 gilt ein gemeinsames Schema für alle Phasen außer X84: „GAEB_DA_XML 3.1 2009-12.xsd“
  return suche(`(^|[_X])${phase}[_ ]${v}([_ ]|\\.xsd)`) ?? (phase === '84' ? undefined : suche(`^GAEB_DA_XML[_ ]${v}[_ ]`));
}

const OPT = ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_BIG_LINES;
const details = (e: unknown) => (e instanceof XmlLibError ? e.details.map((d) => ({ zeile: d.line, text: d.message.trim() })) : [{ text: String(e) }]);

/** Prüft eine GAEB-Datei gegen die vom Nutzer bereitgestellten Schemadateien. */
export function pruefeGegenSchema(bytes: Uint8Array, phase: string, version: string, dateien: SchemaDatei[]): SchemaErgebnis {
  const haupt = waehleSchema(dateien, phase, version);
  if (!haupt) return { status: 'kein-schema', fehler: [] };

  // Eingebundene Dateien (xs:include) werden aus dem Speicher bedient, nie aus dem Netz.
  const basis = 'schema:///';
  const vorrat: Record<string, Uint8Array> = {};
  for (const d of dateien) { vorrat[basis + d.name] = d.inhalt; vorrat[d.name] = d.inhalt; }
  xmlRegisterInputProvider(new XmlBufferInputProvider(vorrat));
  let xsdDoc: XmlDocument | undefined, pruefer: XsdValidator | undefined, doc: XmlDocument | undefined;
  try {
    try {
      xsdDoc = XmlDocument.fromBuffer(haupt.inhalt, { url: basis + haupt.name, option: OPT });
      pruefer = XsdValidator.fromDoc(xsdDoc);
    } catch (e) {
      return { status: 'schema-defekt', schema: haupt.name, fehler: details(e) };
    }
    try {
      doc = XmlDocument.fromBuffer(bytes, { option: OPT | ParseOption.XML_PARSE_NO_XXE | ParseOption.XML_PARSE_HUGE });
      pruefer.validate(doc);
      return { status: 'gueltig', schema: haupt.name, fehler: [] };
    } catch (e) {
      return { status: 'ungueltig', schema: haupt.name, fehler: details(e) };
    }
  } finally {
    doc?.dispose(); pruefer?.dispose(); xsdDoc?.dispose();
    xmlCleanupInputProvider();
  }
}
