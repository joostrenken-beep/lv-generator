import pdfMake from 'pdfmake/build/pdfmake.min.js';
import schriften from 'pdfmake/build/vfs_fonts.js';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces.js';
import { Dez, menge } from '../zahl.ts';
import { type AusschreibungsLv, type AusschreibungsTitel, datumDeutsch, mitLeerfeld, auftraggeberZeile } from './modell.ts';

const LEER = '................', FARBE = '#a8b5b5';

const positionen = (t: AusschreibungsTitel): Content => ({
  table: {
    headerRows: 1, widths: [54, '*', 52, 32, 54, 58],
    body: [
      ['OZ', 'Leistung', 'Menge', 'Einheit', 'EP in €', 'GP in €'].map((x, i): TableCell => ({ text: x, bold: true, fillColor: '#e3ebeb', alignment: i === 2 || i > 3 ? 'right' : 'left' })),
      ...t.positionen.map((x): TableCell[] => [x.oz, { stack: [{ text: x.kurztext, bold: true, margin: [0, 0, 0, 3] }, ...(x.langtext ? [mitLeerfeld(x.langtext)] : [])] }, { text: menge(new Dez(x.menge)), alignment: 'right' }, x.einheit, { text: LEER, alignment: 'right' }, { text: LEER, alignment: 'right' }]),
    ],
  },
  layout: { hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => FARBE, paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 3, paddingRight: () => 3 },
});

/** Ausschreibungsfassung mit leeren Preisfeldern. Inhalt und Reihenfolge wie in Word. */
export async function schreibePdf(lv: AusschreibungsLv): Promise<Uint8Array<ArrayBuffer>> {
  const feld = (name: string, wert: string): Content[] => (wert ? [{ text: [{ text: `${name}: `, bold: true }, wert], margin: [0, 0, 0, 8] }] : []);
  const unten = (text: string): Content => ({ columns: [{ text, width: '*' }, { text: `${LEER}${LEER} €`, width: 150, alignment: 'right' }], margin: [0, 6, 0, 0], unbreakable: true });
  const h = (text: string, stufe: 1 | 2, umbruch = false): Content => ({ text, fontSize: stufe === 1 ? 14 : 11.5, bold: true, margin: [0, umbruch ? 0 : 16, 0, 7], tocItem: true, tocMargin: [stufe === 1 ? 0 : 12, 3, 0, 0], ...(umbruch && { pageBreak: 'before' }), headlineLevel: stufe });
  const inhalt: TDocumentDefinitions = {
    pageSize: 'A4', pageMargins: [57, 57, 57, 57], defaultStyle: { fontSize: 9, lineHeight: 1.15 },
    info: { title: lv.bezeichnung, subject: 'Leistungsverzeichnis', author: '', creator: 'LV-Generator', producer: 'LV-Generator' },
    footer: (seite, alle) => (seite === 1 ? null : { columns: [lv.bezeichnung, { text: `Seite ${seite} von ${alle}`, alignment: 'right', width: 90 }], fontSize: 8, margin: [57, 20, 57, 0] }),
    // Eine Überschrift nie allein am Seitenende stehen lassen
    pageBreakBefore: (k) => !!k.headlineLevel && !k.pageBreak && (k.startPosition?.top ?? 0) > 700,
    content: [
      { text: 'Leistungsverzeichnis', fontSize: 24, bold: true, margin: [0, 130, 0, 20] }, { text: lv.bezeichnung, fontSize: 16, margin: [0, 0, 0, 35] },
      ...feld('Nummer', lv.nummer), ...feld('Ort', lv.ort), ...feld('Auftraggeber', auftraggeberZeile(lv)), ...feld('Stand', datumDeutsch(lv.datum)),
      { text: 'Vom Bieter auszufüllen', bold: true, margin: [0, 90, 0, 15] },
      ...['Bieter (Name, Anschrift)', 'Ort, Datum', 'Unterschrift'].map((x): Content => ({ columns: [{ text: `${x}:`, width: 120 }, { text: '_'.repeat(70), width: '*' }], margin: [0, 0, 0, 22] })),
      { toc: { title: { text: 'Inhaltsverzeichnis', fontSize: 14, bold: true, margin: [0, 0, 0, 8] } }, pageBreak: 'before' },
      ...(lv.vorbemerkungen ? [h('Vorbemerkungen', 1, true), { text: lv.vorbemerkungen } as Content] : []),
      ...lv.lose.flatMap((l, i) => [
        ...(l.nr ? [h(`${l.oz} ${l.name}`, 1, true)] : []),
        ...l.titel.flatMap((t, j) => [h(`${t.oz} ${t.name}`, l.nr ? 2 : 1, !l.nr && i + j === 0), ...(t.positionen.length ? [positionen(t)] : []), unten(`Summe Titel ${t.oz} ${t.name}`)]),
      ]),
      h('Zusammenstellung', 1, true),
      ...lv.lose.flatMap((l) => [...l.titel.map((t) => unten(`${t.oz} ${t.name}`)), ...(l.nr ? [unten(`Summe ${l.oz} ${l.name}`)] : [])]),
      ...['Summe netto', 'Umsatzsteuer ........ %', 'Summe brutto'].map(unten),
    ],
  };
  // Schriften liegen im Programm, es wird nichts nachgeladen.
  pdfMake.addVirtualFileSystem(schriften);
  return new Uint8Array(await pdfMake.createPdf(inhalt).getBuffer());
}
