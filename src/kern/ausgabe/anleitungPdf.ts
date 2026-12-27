import pdfMake from 'pdfmake/build/pdfmake.min.js';
import schriften from 'pdfmake/build/vfs_fonts.js';
import type { Content } from 'pdfmake/interfaces.js';
import { ANLEITUNG, ANLEITUNG_SCHLUSS } from '../anleitung.ts';

export async function schreibeAnleitung(): Promise<Uint8Array<ArrayBuffer>> {
  pdfMake.addVirtualFileSystem(schriften);
  return new Uint8Array(await pdfMake.createPdf({
    pageSize: 'A4', pageMargins: [57, 50, 57, 50], defaultStyle: { fontSize: 10.5, lineHeight: 1.2 }, info: { title: 'Kurzanleitung LV-Generator' },
    footer: (seite, alle) => ({ text: `Seite ${seite} von ${alle}`, alignment: 'right', fontSize: 8, margin: [57, 15, 57, 0] }),
    pageBreakBefore: (k) => !!k.headlineLevel && (k.startPosition?.top ?? 0) > 700,
    content: [
      { text: 'LV-Generator: Kurzanleitung', fontSize: 18, bold: true, margin: [0, 0, 0, 4] },
      ...ANLEITUNG.flatMap((a): Content[] => [{ text: a.titel, fontSize: 12.5, bold: true, margin: [0, 11, 0, 4], headlineLevel: 1 }, { ol: a.punkte.map((p) => ({ text: p, margin: [0, 0, 0, 3] })) }]),
      { text: ANLEITUNG_SCHLUSS, bold: true, margin: [0, 12, 0, 0] },
    ],
  }).getBuffer());
}
