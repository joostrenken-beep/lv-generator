/**
 * Erzeugt vollständig erfundene LVs als GAEB DA XML (X83, X84, X86).
 * Summen werden hier bewusst ohne den Rechenkern der App in ganzen Cent (BigInt) gebildet,
 * damit Tests einen Fehler im Rechenkern aufdecken.
 */
export interface BPos {
  nr: string; kurz: string; lang?: string[];
  /** Menge in Tausendstel, z. B. 12500 = 12,500 */
  menge?: number; einheit?: string;
  /** Einheitspreis in Cent */
  ep?: number;
  art?: 'grund' | 'alternativ' | 'bedarf-ohne' | 'bedarf-mit' | 'stundenlohn' | 'zuschlag';
  gruppe?: string; pauschal?: boolean;
  /** Bieterfeld am Ende des Langtextes */
  bieterfeld?: string; bieterantwort?: string;
  /** Zuschlag in Prozent auf alle zuvor im Titel stehenden Positionen */
  prozent?: number;
}
export interface BTitel { nr: string; name: string; hinweis?: string; los?: boolean; unter?: BTitel[]; pos?: BPos[] }
export interface BLv {
  projekt: string; nummer: string; ort: string; datum: string;
  bieter: string; vorbemerkung: string[]; titel: BTitel[];
}
export type BPhase = '83' | '84' | '86';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cent = (c: bigint) => `${c < 0n ? '-' : ''}${(c < 0n ? -c : c) / 100n}.${String((c < 0n ? -c : c) % 100n).padStart(2, '0')}`;
const tausendstel = (n: number) => `${Math.trunc(n / 1000)}.${String(n % 1000).padStart(3, '0')}`;
const rund = (zaehler: bigint, nenner: bigint) => (zaehler * 2n + nenner) / (nenner * 2n);

const zaehlt = (p: BPos) => p.art !== 'alternativ' && p.art !== 'bedarf-ohne';
function gp(p: BPos, bisher: bigint): bigint {
  if (p.art === 'zuschlag') return rund(bisher * BigInt(p.prozent ?? 0), 100n);
  return rund(BigInt(p.menge ?? 1000) * BigInt(p.ep ?? 0), 1000n);
}
export function summeCent(titel: BTitel[]): bigint {
  let s = 0n;
  for (const t of titel) {
    let lokal = 0n;
    for (const p of t.pos ?? []) if (zaehlt(p)) lokal += gp(p, lokal);
    s += lokal + summeCent(t.unter ?? []);
  }
  return s;
}

const span = (s: string) => `<p><span>${esc(s)}</span></p>`;

export function gaebXml(lv: BLv, phase: BPhase, version = '3.3'): string {
  let id = 0;
  const nid = (b: string) => `${b}${++id}`;
  const preise = phase !== '83', texte = phase !== '84';

  const beschreibung = (p: BPos): string => {
    const feld = p.bieterfeld
      ? `<TextComplement Kind="Bidder" MarkLbl="1">${texte ? `<ComplCaption>${span(p.bieterfeld)}</ComplCaption>` : ''}<ComplBody>${preise && p.bieterantwort ? span(p.bieterantwort) : span('..........')}</ComplBody></TextComplement>`
      : '';
    if (!texte) return feld ? `<Description><CompleteText><DetailTxt>${feld}</DetailTxt></CompleteText></Description>` : '';
    const kurz = `<OutlineText><OutlTxt><TextOutlTxt>${span(p.kurz)}</TextOutlTxt></OutlTxt></OutlineText>`;
    const lang = `<DetailTxt><Text>${(p.lang ?? [p.kurz]).map(span).join('')}</Text>${feld}</DetailTxt>`;
    return `<Description><CompleteText>${lang}${kurz}</CompleteText></Description>`;
  };

  const position = (p: BPos, bisher: bigint): string => {
    const kopf = `ID="${nid('I')}" RNoPart="${esc(p.nr)}"`;
    if (p.art === 'zuschlag') {
      const pr = preise ? `<ITMarkup>${cent(bisher)}</ITMarkup><Markup>${p.prozent}.00</Markup><IT>${cent(gp(p, bisher))}</IT>` : '';
      return `<MarkupItem ${kopf}>${texte ? '<MarkupType>AllInCat</MarkupType>' : ''}${pr}${beschreibung(p)}</MarkupItem>`;
    }
    let art = '';
    if (texte) {
      if (p.art === 'grund' || p.art === 'alternativ') art += `<ALNGroupNo>${p.gruppe}</ALNGroupNo><ALNSerNo>${p.art === 'grund' ? 0 : 1}</ALNSerNo>`;
      if (p.art === 'bedarf-mit') art += '<Provis>WithTotal</Provis>';
      if (p.art === 'bedarf-ohne') art += '<Provis>WithoutTotal</Provis>';
      if (p.art === 'stundenlohn') art += '<HourIt>Yes</HourIt>';
      if (p.pauschal) art += '<LumpSumItem>Yes</LumpSumItem>';
    }
    const menge = texte ? `<Qty>${tausendstel(p.menge ?? 1000)}</Qty><QU>${esc(p.einheit ?? 'St')}</QU>` : '';
    const pr = preise ? `<UP>${cent(BigInt(p.ep ?? 0))}</UP><IT>${cent(gp(p, bisher))}</IT>` : '';
    return `<Item ${kopf}>${art}${menge}${pr}${beschreibung(p)}</Item>`;
  };

  const titel = (t: BTitel): string => {
    let lokal = 0n;
    const hinweis = t.hinweis && texte ? `<Remark ID="${nid('R')}"><Description><CompleteText><DetailTxt><Text>${span(t.hinweis)}</Text></DetailTxt></CompleteText></Description></Remark>` : '';
    const pos = (t.pos ?? []).map((p) => {
      const x = position(p, lokal);
      if (zaehlt(p)) lokal += gp(p, lokal);
      return x;
    }).join('\n');
    const inhalt = (t.unter ?? []).map(titel).join('\n') + (hinweis || pos ? `<Itemlist>${hinweis}${pos}</Itemlist>` : '');
    return `<BoQCtgy ID="${nid('C')}" RNoPart="${esc(t.nr)}">${texte ? `<LblTx>${span(t.name)}</LblTx>` : ''}<BoQBody>${inhalt}</BoQBody>${preise ? `<Totals><Total>${cent(summeCent([t]))}</Total></Totals>` : ''}</BoQCtgy>`;
  };

  const adresse = (name: string) => `<Address><Name1>${esc(name)}</Name1><Street>Beispielweg 1</Street><PCode>00000</PCode><City>${esc(lv.ort)}</City></Address>`;
  const tiefe = (t: BTitel[]): number => (t.length ? 1 + Math.max(...t.map((x) => tiefe(x.unter ?? []))) : 0);
  const ebenen = Array.from({ length: tiefe(lv.titel) }, (_, i) =>
    `<BoQBkdn><Type>${i === 0 && lv.titel[0]?.los ? 'Lot' : 'BoQLevel'}</Type><Length>2</Length><Num>Yes</Num></BoQBkdn>`).join('') +
    '<BoQBkdn><Type>Item</Type><Length>4</Length><Num>Yes</Num></BoQBkdn>';

  return `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${phase}/${version}">
<GAEBInfo><Version>${version}</Version><VersDate>${{ '3.2': '2013-10', '3.4': '2026-09' }[version] ?? '2021-05'}</VersDate><Date>${lv.datum}</Date><Time>12:00:00</Time><ProgSystem>Testdatengenerator</ProgSystem></GAEBInfo>
<PrjInfo><NamePrj>${esc(lv.nummer)}</NamePrj><LblPrj>${esc(lv.projekt)}</LblPrj></PrjInfo>
<Award><DP>${phase}</DP><AwardInfo><Cur>EUR</Cur><CurLbl>Euro</CurLbl></AwardInfo>
${texte ? `<OWN>${adresse('Stadtentwässerung Musterstadt (erfunden)')}</OWN>` : ''}
${preise ? `<CTR>${adresse(lv.bieter)}</CTR>` : ''}
${texte ? `<CnstSite>${adresse('Baustelle')}</CnstSite>` : ''}
${texte ? lv.vorbemerkung.map((v) => `<AddText><DetailAddText>${span(v)}</DetailAddText></AddText>`).join('') : ''}
<BoQ ID="${nid('B')}"><BoQInfo><Name>${esc(lv.nummer)}</Name>${texte ? `<LblBoQ>${esc(lv.projekt)}</LblBoQ><Date>${lv.datum}</Date><OutlCompl>AllTxt</OutlCompl>` : ''}${ebenen}${preise ? `<Totals><Total>${cent(summeCent(lv.titel))}</Total></Totals>` : ''}</BoQInfo>
<BoQBody>
${lv.titel.map(titel).join('\n')}
</BoQBody></BoQ></Award></GAEB>`;
}

/** Kleines LV mit zwei Losen und allen Positionsarten. Alle Namen, Orte und Preise sind erfunden. */
export const BEISPIEL_LV: BLv = {
  projekt: 'Kanalerneuerung Beispielstraße', nummer: 'TEST-001', ort: 'Musterstadt', datum: '2024-03-15',
  bieter: 'Erfundene Tiefbau GmbH',
  vorbemerkung: ['Dieses Leistungsverzeichnis ist vollständig erfunden und dient nur dem Test.', 'Das Netz ist als Trennsystem ausgeführt.'],
  titel: [
    { nr: '01', name: 'Schmutzwasserkanal offene Bauweise', los: true, unter: [
      { nr: '01', name: 'Baustelleneinrichtung', hinweis: 'Die Zufahrt für Anlieger ist aufrechtzuerhalten.', pos: [
        { nr: '0010', kurz: 'Baustelle einrichten', menge: 1000, einheit: 'psch', ep: 1250000, pauschal: true, lang: ['Baustelle einrichten, vorhalten und räumen.', 'Einschließlich aller Geräte & Unterkünfte.'] },
        { nr: '0020', kurz: 'Verkehrssicherung halbseitige Sperrung', menge: 12000, einheit: 'Wo', ep: 48550 },
      ] },
      { nr: '02', name: 'Erdarbeiten', pos: [
        { nr: '0010', kurz: 'Asphalt aufbrechen, Dicke bis 15 cm', menge: 312500, einheit: 'm2', ep: 1385 },
        { nr: '0020', kurz: 'Boden Graben lösen, Tiefe bis 3,50 m', menge: 1048375, einheit: 'm3', ep: 2847, lang: ['Boden für Rohrgraben profilgerecht lösen, laden und fördern.', 'Tiefe über 1,75 bis 3,50 m.'] },
        { nr: '0030', kurz: 'Verbau, Verbauplatten', menge: 1420750, einheit: 'm2', ep: 995, art: 'grund', gruppe: '1' },
        { nr: '0040', kurz: 'Verbau, Gleitschienen', menge: 1420750, einheit: 'm2', ep: 1840, art: 'alternativ', gruppe: '1' },
        { nr: '0050', kurz: 'Wasserhaltung vorhalten', menge: 30000, einheit: 'd', ep: 21500, art: 'bedarf-ohne' },
        { nr: '0060', kurz: 'Bodenaustausch', menge: 85333, einheit: 'm3', ep: 3999, art: 'bedarf-mit' },
      ] },
      { nr: '03', name: 'Rohrleitungen und Schächte', pos: [
        { nr: '0010', kurz: 'Rohr Steinzeug DN 250 verlegen', menge: 245800, einheit: 'm', ep: 11835, bieterfeld: 'Angebotenes Fabrikat:', bieterantwort: 'Fantasierohr 250' },
        { nr: '0020', kurz: 'Schacht DN 1000, Tiefe bis 3,00 m', menge: 7000, einheit: 'St', ep: 248990 },
        { nr: '0030', kurz: 'Anschlussleitung DN 150 herstellen', menge: 64250, einheit: 'm', ep: 14215 },
        { nr: '0040', kurz: 'Zuschlag Arbeiten in beengten Verhältnissen', art: 'zuschlag', prozent: 5 },
      ] },
    ] },
    { nr: '02', name: 'Regenwasserkanal Sanierung', los: true, unter: [
      { nr: '01', name: 'Schlauchlining', pos: [
        { nr: '0010', kurz: 'Kanal reinigen DN 300', menge: 180400, einheit: 'm', ep: 465 },
        { nr: '0020', kurz: 'Schlauchliner DN 300 einbauen', menge: 180400, einheit: 'm', ep: 13750 },
        { nr: '0030', kurz: 'Anschluss öffnen DN 150', menge: 14000, einheit: 'St', ep: 18500 },
      ] },
      { nr: '02', name: 'Stundenlohnarbeiten', pos: [
        { nr: '0010', kurz: 'Facharbeiter', menge: 24500, einheit: 'h', ep: 6825, art: 'stundenlohn' },
        { nr: '0020', kurz: 'Hydraulikbagger bis 15 t', menge: 16000, einheit: 'h', ep: 9250, art: 'stundenlohn' },
      ] },
    ] },
  ],
};

/** Großes, zufällig (aber wiederholbar) erzeugtes LV für Belastungstests. */
export function grossesLv(anzahl: number): BLv {
  let z = 42;
  const zufall = (bis: number) => { z = (z * 1103515245 + 12345) % 2147483648; return Math.floor((z / 2147483648) * bis); };
  const titel: BTitel[] = [];
  for (let i = 0; i < anzahl; i++) {
    const t = Math.floor(i / 25);
    titel[t] ??= { nr: String(t + 1).padStart(2, '0'), name: `Titel ${t + 1}`, pos: [] };
    const dn = [150, 200, 250, 300, 400][zufall(5)];
    titel[t].pos!.push({
      nr: String(((i % 25) + 1) * 10).padStart(4, '0'), kurz: `Rohr DN ${dn} verlegen, Variante ${i + 1}`,
      menge: 1 + zufall(2000000), einheit: 'm', ep: 1 + zufall(50000),
      lang: Array.from({ length: 6 }, (_, k) => `Absatz ${k + 1}: Rohrleitung DN ${dn} nach Zeichnung liefern, verlegen und einschließlich aller Nebenarbeiten fertigstellen.`),
    });
  }
  return { ...BEISPIEL_LV, projekt: `Belastungstest ${anzahl} Positionen`, nummer: `TEST-${anzahl}`, titel };
}

/** Drei erfundene Projekte mit denselben Leistungen zu verschiedenen Zeiten und Preisen, zum Ausprobieren der Preisauswertung. */
export const BEISPIEL_PROJEKTE: BLv[] = ([['A', '2022-02-15', 86], ['B', '2024-03-15', 100], ['C', '2025-10-15', 113]] as const).map(([n, datum, prozent]) => {
  const preis = (t: BTitel): BTitel => ({ ...t, ...(t.unter && { unter: t.unter.map(preis) }), ...(t.pos && { pos: t.pos.map((p) => ({ ...p, ...(p.ep !== undefined && { ep: Math.round((p.ep * prozent) / 100) }) })) }) });
  return { ...BEISPIEL_LV, projekt: `Beispielprojekt ${n} (erfunden)`, nummer: `TEST-${n}`, datum, titel: BEISPIEL_LV.titel.map(preis) };
});
