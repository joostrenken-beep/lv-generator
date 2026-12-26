import { importiereGaeb } from '../gaeb/importer.ts';
import { flach } from '../typen.ts';
import { Dez } from '../zahl.ts';
import { allePositionen, type AusschreibungsLv, type AusschreibungsPosition, BIETERFELD } from './modell.ts';

export const GAEB_VERSION = '3.3';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const absatz = (s: string) => (s ? `<p><span>${esc(s)}</span></p>` : '<p><br/></p>');

/** Langtext mit Bieterfeldern. Zeilen mit einem Feld werden zu Vortext, Feld und Nachtext. */
export function langtextXml(text: string): string {
  let aus = '', block: string[] = [];
  const schliesse = () => { if (block.length) aus += `<Text>${block.map(absatz).join('')}</Text>`; block = []; };
  text.split('\n').forEach((z, i, alle) => {
    const teile = z.split(BIETERFELD);
    if (teile.length === 1) return void block.push(z);
    // Ohne Satzende davor zöge ein lesendes Programm das Feld in die vorige Zeile. Eine Leerzeile verhindert das.
    if (i > 0 && !/[.!?;]$/.test(alle[i - 1]!)) block.push('');
    schliesse();
    for (let k = 1; k < teile.length; k += 2) {
      const vor = k === 1 ? teile[0]!.trim() : '', nach = teile[k + 1]!.trim();
      aus += `<TextComplement Kind="Bidder" MarkLbl="${esc(teile[k]!)}">${vor && `<ComplCaption>${absatz(vor)}</ComplCaption>`}<ComplBody>${absatz('..........')}</ComplBody>${nach && `<ComplTail>${absatz(nach)}</ComplTail>`}</TextComplement>`;
    }
  });
  schliesse();
  return aus;
}

/** Schreibt eine Angebotsaufforderung (X83). Reihenfolge der Elemente nach der freien Bibliothek pyGAEB, noch nicht am offiziellen Schema geprüft. */
export function schreibeX83(lv: AusschreibungsLv): Uint8Array<ArrayBuffer> {
  let id = 0;
  const nid = (b: string) => `${b}${++id}`, mitLos = lv.lose.some((l) => l.nr), name = lv.nummer || 'LV';
  const position = (p: AusschreibungsPosition) => {
    const kurz = `<OutlineText><OutlTxt><TextOutlTxt>${absatz(p.kurztext)}</TextOutlTxt></OutlTxt></OutlineText>`;
    return `<Item ID="${nid('I')}" RNoPart="${p.nr}">${p.einheit === 'psch' ? '<LumpSumItem>Yes</LumpSumItem>' : ''}<Qty>${new Dez(p.menge).toFixed(3)}</Qty><QU>${esc(p.einheit)}</QU><Description>${p.langtext ? `<CompleteText><DetailTxt>${langtextXml(p.langtext)}</DetailTxt>${kurz}</CompleteText>` : kurz}</Description></Item>`;
  };
  const gruppe = (nr: string, titel: string, inhalt: string) => `<BoQCtgy ID="${nid('C')}" RNoPart="${nr}"><LblTx>${absatz(titel)}</LblTx><BoQBody>${inhalt}</BoQBody></BoQCtgy>`;
  const lose = lv.lose.map((l) => {
    const t = l.titel.map((x) => gruppe(x.nr, x.name, x.positionen.length ? `<Itemlist>\n${x.positionen.map(position).join('\n')}\n</Itemlist>` : '')).join('\n');
    return mitLos ? gruppe(l.nr, l.name, t) : t;
  }).join('\n');
  const breite = (n: string[]) => Math.max(...n.map((x) => x.length), 1);
  const ebene = (art: string, n: string[]) => `<BoQBkdn><Type>${art}</Type><Length>${breite(n)}</Length><Num>Yes</Num></BoQBkdn>`;
  const titel = lv.lose.flatMap((l) => l.titel);
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/${GAEB_VERSION}">
<GAEBInfo><Version>${GAEB_VERSION}</Version><VersDate>2021-05</VersDate><Date>${lv.datum}</Date><ProgSystem>LV-Generator</ProgSystem></GAEBInfo>
<PrjInfo><NamePrj>${esc(name)}</NamePrj><LblPrj>${esc(lv.bezeichnung)}</LblPrj></PrjInfo>
<Award><DP>83</DP><AwardInfo><Cur>EUR</Cur><CurLbl>Euro</CurLbl></AwardInfo>
${lv.auftraggeber && `<OWN><Address><Name1>${esc(lv.auftraggeber)}</Name1></Address></OWN>`}
${lv.ort && `<CnstSite><CnstSiteName>${esc(lv.ort)}</CnstSiteName></CnstSite>`}
${lv.vorbemerkungen && `<AddText><DetailAddText>${lv.vorbemerkungen.split('\n').map(absatz).join('')}</DetailAddText></AddText>`}
<BoQ ID="${nid('B')}"><BoQInfo><Name>${esc(name)}</Name><LblBoQ>${esc(lv.bezeichnung)}</LblBoQ><Date>${lv.datum}</Date><OutlCompl>AllTxt</OutlCompl>${mitLos ? ebene('Lot', lv.lose.map((l) => l.nr)) : ''}${ebene('BoQLevel', titel.map((t) => t.nr))}${ebene('Item', titel.flatMap((t) => t.positionen.map((p) => p.nr)))}</BoQInfo>
<BoQBody>
${lose}
</BoQBody></BoQ></Award></GAEB>`.replace(/\n{2,}/g, '\n'));
}

/** Liest die fertige Datei mit dem normalen Import zurück und vergleicht sie mit dem Datenstand. Leer = verlustfrei. */
export function pruefeRuecklesen(lv: AusschreibungsLv, bytes: Uint8Array): string[] {
  const dok = importiereGaeb('pruefung.X83', bytes), gelesen = [...flach(dok.gliederung)].map((x) => x.position), soll = allePositionen(lv), aus: string[] = [];
  const eins = (t: string) => t.replace(/\s+/g, ' ');
  if (gelesen.length !== soll.length) aus.push(`${soll.length} Positionen geschrieben, ${gelesen.length} gelesen`);
  soll.forEach((s, i) => {
    const g = gelesen[i];
    if (!g) return;
    if (g.oz !== s.oz) aus.push(`OZ ${s.oz}`);
    if (g.kurztext !== s.kurztext) aus.push(`Kurztext ${s.oz}`);
    if (eins(g.langtext) !== eins(s.langtext)) aus.push(`Langtext ${s.oz}`);
    if (!g.menge?.eq(s.menge)) aus.push(`Menge ${s.oz}`);
    if (g.einheit !== s.einheit) aus.push(`Einheit ${s.oz}`);
    if (g.ep !== null || g.gp !== null) aus.push(`Preis ${s.oz}`);
  });
  if (eins(dok.vorbemerkungen.join('\n')) !== eins(lv.vorbemerkungen)) aus.push('Vorbemerkungen');
  if (dok.projektname !== lv.bezeichnung) aus.push('Bezeichnung');
  return aus;
}
