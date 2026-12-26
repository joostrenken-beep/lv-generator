import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, type IParagraphOptions, Packer, PageBreak, PageNumber, Paragraph, Table, TableCell, TableLayoutType, TableOfContents, TableRow, TextRun, WidthType } from 'docx';
import { Dez, menge } from '../zahl.ts';
import { type AusschreibungsLv, type AusschreibungsTitel, datumDeutsch, mitLeerfeld, auftraggeberZeile } from './modell.ts';

const LEER = '................', BREITEN = [1190, 3950, 1080, 900, 1230, 1288];
const linie = { style: BorderStyle.SINGLE, size: 4, color: 'A8B5B5' }, ohne = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const p = (text: string, o: IParagraphOptions = {}, fett = false) => new Paragraph({ ...o, children: [new TextRun({ text, bold: fett })] });
const zelle = (inhalt: Paragraph[], i: number, kopf = false) => new TableCell({ children: inhalt, width: { size: BREITEN[i]!, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 70, right: 70 }, ...(kopf && { shading: { fill: 'E3EBEB' } }) });
const rechts = { alignment: AlignmentType.RIGHT };

function positionen(t: AusschreibungsTitel): Table {
  const kopf = new TableRow({ tableHeader: true, children: ['OZ', 'Leistung', 'Menge', 'Einheit', 'EP in €', 'GP in €'].map((x, i) => zelle([p(x, i === 2 || i > 3 ? rechts : {}, true)], i, true)) });
  return new Table({
    layout: TableLayoutType.FIXED, width: { size: BREITEN.reduce((a, b) => a + b), type: WidthType.DXA }, columnWidths: BREITEN,
    borders: { top: linie, bottom: linie, left: ohne, right: ohne, insideHorizontal: linie, insideVertical: ohne },
    rows: [kopf, ...t.positionen.map((x) => new TableRow({ children: [
      zelle([p(x.oz)], 0), zelle([p(x.kurztext, { spacing: { after: 60 }, keepNext: true }, true), ...(x.langtext ? mitLeerfeld(x.langtext).split('\n').map((z) => p(z)) : [])], 1),
      zelle([p(menge(new Dez(x.menge)), rechts)], 2), zelle([p(x.einheit)], 3), zelle([p(LEER, rechts)], 4), zelle([p(LEER, rechts)], 5)] }))],
  });
}

/** Ausschreibungsfassung mit leeren Preisfeldern. */
export async function schreibeWord(lv: AusschreibungsLv): Promise<Uint8Array<ArrayBuffer>> {
  const mitLos = lv.lose.some((l) => l.nr), feld = (name: string, wert: string) => (wert ? [new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: `${name}: `, bold: true }), new TextRun(wert)] })] : []);
  const unten = (text: string) => new Paragraph({ tabStops: [{ type: 'right', position: 9638 }], spacing: { before: 100 }, children: [new TextRun({ text: `${text}\t${LEER}${LEER} €` })] });
  const titelebene = mitLos ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1;
  const doc = new Document({
    title: lv.bezeichnung, subject: 'Leistungsverzeichnis', creator: 'LV-Generator', lastModifiedBy: 'LV-Generator', description: '',
    features: { updateFields: true },
    styles: { default: { document: { run: { font: 'Arial', size: 18 } }, title: { run: { font: 'Arial', size: 48, bold: true } }, heading1: { run: { font: 'Arial', size: 28, bold: true }, paragraph: { spacing: { before: 360, after: 140 }, keepNext: true } }, heading2: { run: { font: 'Arial', size: 23, bold: true }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true } } } },
    sections: [{
      properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: { first: new Footer({ children: [new Paragraph('')] }), default: new Footer({ children: [new Paragraph({ tabStops: [{ type: 'right', position: 9638 }], children: [new TextRun({ text: `${lv.bezeichnung}\tSeite `, size: 16 }), new TextRun({ children: [PageNumber.CURRENT, ' von ', PageNumber.TOTAL_PAGES], size: 16 })] })] }) },
      children: [
        new Paragraph({ heading: HeadingLevel.TITLE, spacing: { before: 2600, after: 400 }, children: [new TextRun('Leistungsverzeichnis')] }),
        new Paragraph({ spacing: { after: 700 }, children: [new TextRun({ text: lv.bezeichnung, size: 32 })] }),
        ...feld('Nummer', lv.nummer), ...feld('Ort', lv.ort), ...feld('Auftraggeber', auftraggeberZeile(lv)), ...feld('Stand', datumDeutsch(lv.datum)),
        p('Vom Bieter auszufüllen', { spacing: { before: 1800, after: 300 } }, true),
        ...['Bieter (Name, Anschrift)', 'Ort, Datum', 'Unterschrift'].map((x) => new Paragraph({ tabStops: [{ type: 'right', position: 9638, leader: 'underscore' }], spacing: { after: 420 }, children: [new TextRun(`${x}: \t`)] })),
        new Paragraph({ children: [new PageBreak()] }),
        p('Inhaltsverzeichnis', { spacing: { after: 200 } }, true),
        new TableOfContents('Inhaltsverzeichnis', { hyperlink: true, headingStyleRange: '1-2' }),
        ...(lv.vorbemerkungen ? [new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun('Vorbemerkungen')] }), ...lv.vorbemerkungen.split('\n').map((x) => p(x, { spacing: { after: 80 } }))] : []),
        ...lv.lose.flatMap((l, i) => [
          ...(l.nr ? [new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun(`${l.oz} ${l.name}`)] })] : []),
          ...l.titel.flatMap((t, j) => [new Paragraph({ heading: titelebene, pageBreakBefore: !l.nr && i + j === 0, children: [new TextRun(`${t.oz} ${t.name}`)] }), ...(t.positionen.length ? [positionen(t)] : []), unten(`Summe Titel ${t.oz} ${t.name}`)]),
        ]),
        new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun('Zusammenstellung')] }),
        ...lv.lose.flatMap((l) => [...l.titel.map((t) => unten(`${t.oz} ${t.name}`)), ...(l.nr ? [unten(`Summe ${l.oz} ${l.name}`)] : [])]),
        ...['Summe netto', 'Umsatzsteuer ........ %', 'Summe brutto'].map(unten),
      ],
    }],
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}
