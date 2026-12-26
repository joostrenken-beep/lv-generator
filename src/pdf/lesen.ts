import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PdfSeite } from '../kern/pdf/zeilen.ts';
import { ImportFehler } from '../kern/typen.ts';

export type PdfDokument = PDFDocumentProxy;

export async function oeffnePdf(bytes: Uint8Array): Promise<PdfDokument> {
  try {
    // Kopie, weil pdf.js den Puffer an den Hintergrundprozess abgibt.
    return await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true, isEvalSupported: false, verbosity: 0 } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  } catch (e) {
    if (e instanceof Error && e.name === 'PasswordException') throw new ImportFehler('pdf-passwort', 'Das PDF ist mit einem Passwort geschützt. Bitte speichern Sie es ohne Passwort und wählen Sie es erneut aus.');
    throw new ImportFehler('pdf-defekt', 'Das PDF lässt sich nicht öffnen. Es ist vermutlich beschädigt oder unvollständig übertragen worden.');
  }
}

async function leseSeite(seite: PDFPageProxy): Promise<PdfSeite> {
  const sicht = seite.getViewport({ scale: 1 });
  const inhalt = await seite.getTextContent();
  const stuecke: PdfSeite['stuecke'] = [];
  for (const i of inhalt.items) {
    if (!('str' in i) || i.str === '') continue;
    const m = pdfjs.Util.transform(sicht.transform, i.transform) as number[];
    // Senkrecht gestellter Text (Randvermerke) gehört nicht zu den Zeilen.
    if (Math.abs(m[1]!) > Math.abs(m[0]!)) continue;
    stuecke.push({ text: i.str, x: m[4]!, y: m[5]!, breite: i.width, hoehe: Math.hypot(m[2]!, m[3]!), schrift: i.fontName });
  }
  const aus: PdfSeite = { breite: sicht.width, hoehe: sicht.height, stuecke };
  if (stuecke.length < 5) {
    const { fnArray } = await seite.getOperatorList();
    aus.bilder = fnArray.some((f) => f === pdfjs.OPS.paintImageXObject || f === pdfjs.OPS.paintInlineImageXObject || f === pdfjs.OPS.paintImageMaskXObject);
  }
  return aus;
}

export async function leseSeiten(doc: PdfDokument, fortschritt?: (n: number) => void): Promise<PdfSeite[]> {
  const seiten: PdfSeite[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const s = await doc.getPage(n);
    seiten.push(await leseSeite(s));
    s.cleanup();
    fortschritt?.(n);
  }
  return seiten;
}
