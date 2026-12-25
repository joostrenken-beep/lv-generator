import { ImportFehler } from '../typen.ts';

/**
 * Prüft anhand des Inhalts (nicht nur der Endung), ob die Datei GAEB DA XML sein kann.
 * Wirft ImportFehler mit klarer Meldung für alles, was diese Version nicht liest.
 */
export function pruefeDateiformat(dateiname: string, bytes: Uint8Array): void {
  if (bytes.length === 0) throw new ImportFehler('datei-leer', 'Die Datei ist leer.');

  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const kopf = new TextDecoder(utf16 ? (bytes[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'latin1')
    .decode(bytes.slice(0, 2000))
    .replace(/^\uFEFF|^\u00EF\u00BB\u00BF/, '')
    .trimStart();
  const endung = dateiname.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';

  if (kopf.startsWith('%PDF'))
    throw new ImportFehler('format-pdf', 'Das ist eine PDF-Datei. Der PDF-Import folgt in einer späteren Version. Bitte verwenden Sie die GAEB-Datei (X83, X84 oder X86).');
  if (kopf.startsWith('PK'))
    throw new ImportFehler('format-zip', 'Das ist ein ZIP-Archiv oder eine Office-Datei. Bitte entpacken Sie das Archiv und wählen Sie die GAEB-Datei (X83, X84 oder X86) aus.');
  if (/^#begin\s*\[\s*gaeb/i.test(kopf) || /^p8\d$/.test(endung))
    throw new ImportFehler('format-gaeb2000', 'Das ist eine Datei im Format GAEB 2000 (P83/P84). Dieses Format wird nicht unterstützt. Bitte exportieren Sie das LV aus Ihrem AVA-Programm als GAEB DA XML (X83, X84 oder X86).');
  if (kopf.startsWith('<')) return;
  if (/^d8\d$/.test(endung) || /^0{2}.{8,}8\d/.test(kopf))
    throw new ImportFehler('format-gaeb90', 'Das ist eine Datei im Format GAEB 90 (D83/D84). Dieses Format wird nicht unterstützt. Bitte exportieren Sie das LV aus Ihrem AVA-Programm als GAEB DA XML (X83, X84 oder X86).');
  throw new ImportFehler('format-unbekannt', 'Das Dateiformat wurde nicht erkannt. Unterstützt werden GAEB-DA-XML-Dateien (X83, X84 und X86).');
}
