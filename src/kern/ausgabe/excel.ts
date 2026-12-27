import { strToU8, zipSync } from 'fflate';
import type { Nachweis } from '../lv/berechnung.ts';
import { type LvPosition, nummeriere, type Stand } from '../lv/stand.ts';
import { Dez, rundeGeld } from '../zahl.ts';
import { type Befund, befundSchluessel } from './pruefung.ts';
import { ANGABEN_LEER, bereinige, datumDeutsch, nummeriereFelder } from './modell.ts';

const esc = (s: string) => bereinige(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Reihenfolge = Formatnummer in Excel. fuellung/schrift/zahl verweisen auf die Listen in styles.xml. */
const FORMATE = {
  text: [0, 0, 0], kopf: [1, 2, 0], stand: [0, 0, 0], intern: [2, 0, 0], ueber: [3, 0, 0], menge: [0, 0, 164], ep: [0, 0, 165], gp: [0, 0, 4], titel: [1, 3, 0], titelgp: [1, 3, 4],
  annahme: [0, 4, 165], luecke: [0, 5, 165], fett: [1, 0, 0], fettgp: [1, 0, 4], prozent: [0, 4, 10],
} as const;
type Format = keyof typeof FORMATE;
type Zelle = { f: Format; t?: string; z?: Dez | null; formel?: string } | null;
interface Blatt { name: string; breiten: number[]; zeilen: Zelle[][]; kopfzeile: number }

const t = (s: string, f: Format = 'text'): Zelle => ({ f, t: s });
const z = (d: string | Dez | null, f: Format): Zelle => ({ f, z: d === null ? null : new Dez(d) });
/** Formel mit bereits berechnetem Ergebnis, damit auch einfache Betrachter Werte zeigen. */
const fx = (formel: string, d: Dez | null, f: Format): Zelle => ({ f, formel, z: d });
const INTERN = 'INTERN, VERTRAULICH: enthält Preise und Preisherkunft. Nicht weitergeben.';

function blattXml(b: Blatt): string {
  const zellen = b.zeilen.map((zeile, i) => `<row r="${i + 1}">${zeile.map((c, j) => {
    if (!c) return '';
    const r = `r="${String.fromCharCode(65 + j)}${i + 1}" s="${Object.keys(FORMATE).indexOf(c.f)}"`;
    if (c.formel) return c.z ? `<c ${r}><f>${esc(c.formel)}</f><v>${c.z.toFixed()}</v></c>` : `<c ${r} t="str"><f>${esc(c.formel)}</f><v></v></c>`;
    if (c.t !== undefined) return c.t ? `<c ${r} t="inlineStr"><is><t xml:space="preserve">${esc(c.t)}</t></is></c>` : `<c ${r}/>`;
    return c.z ? `<c ${r}><v>${c.z.toFixed()}</v></c>` : `<c ${r}/>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="${b.kopfzeile}" topLeftCell="A${b.kopfzeile + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${b.breiten.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${zellen}</sheetData><pageMargins left="0.5" right="0.5" top="0.8" bottom="0.7" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddHeader>&amp;C&amp;BINTERN, VERTRAULICH</oddHeader><oddFooter>&amp;L&amp;A&amp;RSeite &amp;P von &amp;N</oddFooter></headerFooter></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00#"/><numFmt numFmtId="165" formatCode="#,##0.00###"/></numFmts><fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFB3261E"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['FFD5E3E4', 'FFEEF2F1', 'FFFFF0CC', 'FFF9D9D6'].map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`).join('')}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${Object.keys(FORMATE).length}">${Object.entries(FORMATE).map(([n, [s, f, z]]) => `<xf numFmtId="${z}" fontId="${s}" fillId="${f}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"${n === 'intern' || n === 'ueber' || n === 'stand' ? '' : ' wrapText="1"'}${n === 'text' ? ' horizontal="left" indent="1"' : ''}/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const status = (p: LvPosition) => (p.ep === null ? 'Preis fehlt' : p.preisAnnahme ? 'angenommen' : p.hand.includes('ep') ? 'von Hand' : 'Marktpreis');

/** Bepreistes LV mit lebenden Formeln. Nur für den internen Gebrauch. */
export function schreibeExcel(name: string, s: Stand, nachweise: Map<string, Nachweis[]>, datum: string, befunde: Befund[] = []): Uint8Array<ArrayBuffer> {
  const titel = nummeriere(s.lv?.titel ?? []), mitLos = titel.some((x) => x.los), ust = new Dez(s.ausgabe?.ust || ANGABEN_LEER.ust);
  const kopf = (x: string, spalten: string[]): Zelle[][] => [[t(INTERN, 'intern')], [t(`${name}: ${x}`, 'ueber')], [t(`Stand ${datumDeutsch(datum)}. Entwurf, fachlich zu prüfen.`, 'stand')], spalten.map((c) => t(c, 'kopf'))];
  const START = 4;

  // Blatt LV: Spalten A OZ, B Kurztext, C Menge, D Einheit, E EP, F GP, G Preisstatus, H Hinweise
  const lv = kopf('bepreistes LV', ['OZ', 'Kurztext', 'Menge', 'Einheit', 'EP netto (€)', 'GP netto (€)', 'Preisstatus', 'Hinweise']);
  const summen: { oz: string; name: string; zeile: number; summe: Dez; los: string }[] = [];
  let losVorher: string | null = null;
  for (const x of titel) {
    if (mitLos && x.los !== losVorher) lv.push([t(x.oz.split('.')[0]!, 'titel'), t(x.los || 'Ohne Loszuordnung', 'titel'), ...Array.from({ length: 6 }, () => t('', 'titel'))]);
    losVorher = x.los;
    const zeile = lv.length + 1, letzte = zeile + x.positionen.length;
    let summe = new Dez(0);
    const pos = x.positionen.map(({ oz, p }, i): Zelle[] => {
      const n = zeile + 1 + i, gp = p.menge !== null && p.ep !== null ? rundeGeld(new Dez(p.menge).times(p.ep)) : null;
      if (gp) summe = summe.plus(gp);
      return [t(oz), t(p.kurztext), z(p.menge, p.menge === null ? 'luecke' : 'menge'), t(p.einheit), z(p.ep, p.ep === null ? 'luecke' : p.preisAnnahme ? 'annahme' : 'ep'), fx(`IF(COUNT(C${n},E${n})=2,ROUND(C${n}*E${n},2),"")`, gp, 'gp'), t(status(p), p.ep === null ? 'luecke' : p.preisAnnahme ? 'annahme' : 'text'), t([...(p.neu && !p.textGeprueft ? ['neu, Text prüfen'] : []), ...(p.kiText ? ['Text von Copilot'] : []), ...p.hinweise].join('\n'))];
    });
    lv.push([t(x.oz, 'titel'), t(x.titel.name, 'titel'), t('', 'titel'), t('', 'titel'), t('', 'titel'), pos.length ? fx(`SUM(F${zeile + 1}:F${letzte})`, summe, 'titelgp') : z('0', 'titelgp'), t('', 'titel'), t('', 'titel')], ...pos);
    summen.push({ oz: x.oz, name: x.titel.name, zeile, summe, los: x.los });
  }
  const netto = summen.reduce((n, x) => n.plus(x.summe), new Dez(0)), nettoZeile = lv.length + 2;
  // Eine Summe über einzelne Zellen ist in Excel auf 255 Werte begrenzt, eine Addition nicht.
  lv.push([], [null, t('Summe netto', 'fett'), null, null, null, fx(summen.map((x) => `F${x.zeile}`).join('+') || '0', netto, 'fettgp')]);

  const ueb = kopf('Zusammenstellung', ['OZ', 'Titel', 'Summe netto (€)']);
  for (const [i, x] of summen.entries()) {
    if (mitLos && x.los !== summen[i - 1]?.los) {
      const im = summen.filter((y) => y.los === x.los), von = ueb.length + 2;
      ueb.push([t(x.oz.split('.')[0]!, 'titel'), t(x.los || 'Ohne Loszuordnung', 'titel'), fx(`SUM(C${von}:C${von + im.length - 1})`, im.reduce((n, y) => n.plus(y.summe), new Dez(0)), 'titelgp')]);
    }
    ueb.push([t(x.oz), t(x.name), fx(`LV!F${x.zeile}`, x.summe, 'gp')]);
  }
  const n = ueb.length + 2, steuer = rundeGeld(netto.times(ust).div(100)), positionen = titel.flatMap((x) => x.positionen.map((y) => y.p));
  const angenommen = positionen.reduce((m, p) => (p.preisAnnahme && p.menge !== null && p.ep !== null ? m.plus(rundeGeld(new Dez(p.menge).times(p.ep))) : m), new Dez(0));
  const ende = Math.max(nettoZeile - 2, START + 1);
  ueb.push([],
    [null, t('Summe netto', 'fett'), fx(`LV!F${nettoZeile}`, netto, 'fettgp')],
    [null, t('Umsatzsteuersatz (änderbar)'), z(ust.div(100), 'prozent')],
    [null, t('Umsatzsteuer'), fx(`ROUND(C${n}*C${n + 1},2)`, steuer, 'gp')],
    [null, t('Summe brutto', 'fett'), fx(`C${n}+C${n + 2}`, netto.plus(steuer), 'fettgp')], [],
    [null, t('In der Nettosumme enthaltene angenommene Preise'), fx(`SUMIF(LV!G${START + 1}:G${ende},"angenommen",LV!F${START + 1}:F${ende})`, angenommen, 'gp')],
    [null, t('Positionen ohne Preis'), fx(`COUNTIF(LV!G${START + 1}:G${ende},"Preis fehlt")`, new Dez(positionen.filter((p) => p.ep === null).length), 'text')],
    [null, t('Positionen ohne Menge'), z(String(positionen.filter((p) => p.menge === null).length), 'text')]);

  const her = kopf('Preisherkunft', ['OZ', 'Kurztext', 'EP netto (€)', 'Preisstatus', 'Preis ermittelt aus', 'Quell-LV', 'Quellprojekt', 'OZ in der Quelle', 'Preisstand', 'EP der Quelle (€)', 'Grund der Aufnahme']);
  const mengen = kopf('Mengenermittlung', ['OZ', 'Kurztext', 'Ort', 'Rechenweg', 'Teilmenge']), texte = kopf('Langtexte', ['OZ', 'Kurztext', 'Langtext']);
  for (const { oz, p } of titel.flatMap((x) => x.positionen)) {
    const h = p.herkunft;
    her.push([t(oz), t(p.kurztext), z(p.ep, p.preisAnnahme ? 'annahme' : 'ep'), t(status(p)), t(p.preisgrund), t(h?.lv ?? 'keine'), t(h?.projekt ?? ''), t(h?.oz ?? ''), t(h?.preisstand ? `${h.preisstand.slice(5)}/${h.preisstand.slice(0, 4)}` : ''), z(h?.ep ?? null, 'ep'), t(p.grund)]);
    texte.push([t(oz), t(p.kurztext), t(nummeriereFelder(p.langtext) || 'fehlt')]);
    const w = nachweise.get(p.id) ?? [], hand = p.hand.includes('menge') || p.leistung === null;
    mengen.push([t(oz, 'fett'), t(p.kurztext, 'fett'), t(hand ? 'von Hand eingetragen' : '', 'fett'), t(hand && w.length ? 'Der folgende Rechenweg gilt nicht mehr.' : '', 'fett'), t(p.menge === null ? 'fehlt' : `${new Dez(p.menge).toFixed(Math.max(2, new Dez(p.menge).decimalPlaces())).replace('.', ',')} ${p.einheit}`, 'fett')]);
    for (const y of w) mengen.push([null, null, t(y.ort), t(y.schritte.join('\n')), t(y.ergebnis)]);
  }
  const offen = kopf('offene Punkte', ['Art', 'Punkt']), ART = { unbekannt: 'Noch unbekannt', annahme: 'Annahme', hinweis: 'Hinweis' };
  for (const o of s.lv?.offen ?? []) offen.push([t(ART[o.art]), t(o.text)]);
  for (const { oz, p } of titel.flatMap((x) => x.positionen)) {
    if (p.menge === null) offen.push([t('Menge fehlt'), t(`${oz} ${p.kurztext}`)]);
    if (p.ep === null || p.preisAnnahme) offen.push([t(p.ep === null ? 'Preis fehlt' : 'Preis angenommen'), t(`${oz} ${p.kurztext}`)]);
    if (p.neu && !p.textGeprueft) offen.push([t('Text prüfen'), t(`${oz} ${p.kurztext}`)]);
  }

  const bericht = kopf('Prüfbericht', ['Thema', 'Einstufung', 'Befund', 'Stellen', 'Stand']);
  for (const b of befunde) bericht.push([t(b.thema), t(b.art === 'sperre' ? 'vor Ausgabe klären' : 'Hinweis'), t(b.text), t(b.oz.join(', ')), t(b.art === 'warnung' && s.gesehen?.includes(befundSchluessel(b)) ? 'bestätigt' : 'offen')]);

  const blaetter: Blatt[] = [
    { name: 'Zusammenstellung', breiten: [10, 55, 20], zeilen: ueb, kopfzeile: START }, { name: 'LV', breiten: [13, 50, 12, 9, 14, 16, 14, 60], zeilen: lv, kopfzeile: START },
    { name: 'Preisherkunft', breiten: [13, 40, 14, 14, 45, 30, 30, 14, 12, 14, 60], zeilen: her, kopfzeile: START }, { name: 'Mengenermittlung', breiten: [13, 40, 24, 90, 18], zeilen: mengen, kopfzeile: START },
    { name: 'Offene Punkte', breiten: [20, 110], zeilen: offen, kopfzeile: START }, { name: 'Langtexte', breiten: [13, 40, 100], zeilen: texte, kopfzeile: START },
    { name: 'Prüfbericht', breiten: [30, 18, 80, 40, 12], zeilen: bericht, kopfzeile: START },
  ];
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PAKET = 'http://schemas.openxmlformats.org/package/2006', X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const dateien: Record<string, string> = {
    '[Content_Types].xml': `${X}<Types xmlns="${PAKET}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}.styles+xml"/>${blaetter.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${M}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${PAKET}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${blaetter.map((b, i) => `<sheet name="${b.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${blaetter.map((b, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${b.name}'!$${START}:$${START}</definedName>`).join('')}</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `${X}<Relationships xmlns="${PAKET}/relationships">${blaetter.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${blaetter.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES, ...Object.fromEntries(blaetter.map((b, i) => [`xl/worksheets/sheet${i + 1}.xml`, blattXml(b)])),
  };
  return zipSync(Object.fromEntries(Object.entries(dateien).map(([k, v]) => [k, strToU8(v)]))) as Uint8Array<ArrayBuffer>;
}
