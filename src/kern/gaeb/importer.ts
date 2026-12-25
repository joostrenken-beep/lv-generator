import { type Gliederung, ImportFehler, type LvDokument, type Meldung, type Phase, type Position, type Positionsart, flach } from '../typen.ts';
import { type Dez, leseGaebZahl } from '../zahl.ts';
import { pruefeDateiformat } from './format.ts';
import { leseName, leseText } from './text.ts';
import { elemente, kind, kinder, type Knoten, leseXml, wert } from './xmlbaum.ts';

const PHASEN: Record<string, string> = {
  '83': 'Angebotsaufforderung', '84': 'Angebotsabgabe', '86': 'Auftragserteilung',
};

/** Ausgewertet oder bewusst ohne Belang für diese App. Alles andere wird gemeldet. */
const BEKANNT_POSITION = new Set([
  'Description', 'Qty', 'QU', 'UP', 'IT', 'Provis', 'LumpSumItem', 'ALNGroupNo', 'ALNSerNo', 'HourIt', 'NotAppl', 'QtyTBD', 'DiscountPcnt',
  'MarkupType', 'MarkupSubQty', 'ITMarkup', 'Markup', 'MarkupIt', 'KeyIt', 'ProvisAccpt',
  'UPBkdn', 'UPComp1', 'UPComp2', 'UPComp3', 'UPComp4', 'UPComp5', 'UPComp6', 'CtlgAssign', 'QtySplit', 'VAT', 'GUID', 'CONo', 'COStatus',
]);
const BEKANNT_GLIEDERUNG = new Set(['LblTx', 'BoQBody', 'Totals', 'CtlgAssign']);

const ja = (s: string): boolean => /^(yes|true|1)$/i.test(s);

export function importiereGaeb(dateiname: string, bytes: Uint8Array): LvDokument {
  pruefeDateiformat(dateiname, bytes);
  return leseGaebBaum(leseXml(bytes));
}

export function ermittlePhaseUndVersion(wurzel: Knoten): { phase: string; version: string } {
  if (wurzel.name !== 'GAEB') throw new ImportFehler('kein-gaeb', 'Die XML-Datei ist keine GAEB-Datei.');
  const ns = wurzel.ns.match(/DA(\d\d)[A-Z]*\/(\d\.\d)/i);
  const version = wert(wurzel, 'GAEBInfo', 'Version') || ns?.[2] || '';
  const phase = wert(wurzel, 'Award', 'DP').match(/\d\d/)?.[0] ?? ns?.[1] ?? '';
  return { phase, version };
}

export function leseGaebBaum(wurzel: Knoten): LvDokument {
  const { phase, version } = ermittlePhaseUndVersion(wurzel);
  const meldungen: Meldung[] = [];
  const melde = (schwere: Meldung['schwere'], code: string, text: string, k?: Knoten, oz?: string) =>
    meldungen.push({ schwere, code, text, ...(k && { zeile: k.zeile }), ...(oz && { oz }) });

  if (/^[12]\./.test(version))
    throw new ImportFehler('version-alt', `Die Datei hat die GAEB-DA-XML-Version ${version}. Unterstützt werden die Versionen 3.0 bis 3.3. Bitte exportieren Sie das LV in einer neueren Version.`);
  if (!PHASEN[phase])
    throw new ImportFehler('phase-nicht-unterstuetzt', phase
      ? `Die Datei hat die Austauschphase X${phase}. Unterstützt werden X83 (Angebotsaufforderung), X84 (Angebotsabgabe) und X86 (Auftragserteilung).`
      : 'In der Datei ist keine Austauschphase angegeben. Unterstützt werden X83, X84 und X86.');
  if (!/^3\.[0-3]$/.test(version))
    melde('warnung', 'version-unbekannt', `Die GAEB-Version „${version || 'ohne Angabe'}“ ist nicht bekannt. Bitte prüfen Sie den Import besonders sorgfältig.`);

  const award = kind(wurzel, 'Award');
  const boq = kind(award, 'BoQ');
  const boqInfo = kind(boq, 'BoQInfo');
  const body = kind(boq, 'BoQBody');
  if (!body) throw new ImportFehler('kein-lv', 'Die Datei enthält kein Leistungsverzeichnis.');

  const losEbenen = kinder(boqInfo, 'BoQBkdn').map((b) => wert(b, 'Type') === 'Lot');

  const zahl = (k: Knoten, name: string, oz: string): Dez | null => {
    const el = kind(k, name);
    if (!el) return null;
    const roh = wert(el);
    if (roh === '') return null;
    const z = leseGaebZahl(roh);
    if (z === null) melde('fehler', 'zahl-ungueltig', `Der Wert „${roh}“ im Feld ${name} ist keine gültige Zahl. Das Feld bleibt leer.`, el, oz);
    return z;
  };

  const text = (k: Knoten | undefined, oz: string) => {
    const t = leseText(k);
    if (t.bilder > 0) melde('hinweis', 'bild-im-text', `${t.bilder} Bild(er) im Text werden nicht übernommen.`, k, oz);
    return t;
  };

  const lesePosition = (k: Knoten, praefix: string[]): Position => {
    const oz = [...praefix, k.attr.RNoPart?.trim() ?? '', k.attr.RNoIndex?.trim() ?? ''].filter(Boolean).join('.');
    if (!k.attr.RNoPart?.trim()) melde('warnung', 'oz-fehlt', 'Eine Position hat keine eigene Ordnungszahl.', k, oz);

    const beschreibung = kind(k, 'Description');
    const komplett = kind(beschreibung, 'CompleteText');
    const kurz = kind(komplett, 'OutlineText') ?? kind(beschreibung, 'OutlineText');
    const lang = text(kind(komplett, 'DetailTxt') ?? kind(beschreibung, 'DetailTxt'), oz);
    const kurztext = leseText(kurz).text.replace(/\n/g, ' ');

    const zuschlag = k.name === 'MarkupItem';
    const provis = wert(k, 'Provis');
    const serie = wert(k, 'ALNSerNo');
    const entfaellt = ja(wert(k, 'NotAppl'));
    let art: Positionsart = 'normal';
    if (zuschlag) art = 'zuschlag';
    else if (serie !== '') art = /^0+$/.test(serie) ? 'grund' : 'alternativ';
    else if (kind(k, 'Provis')) art = 'bedarf';
    else if (ja(wert(k, 'HourIt'))) art = 'stundenlohn';

    if (kind(k, 'Provis') && provis !== 'WithTotal' && provis !== 'WithoutTotal')
      melde('warnung', 'bedarf-unklar', 'Bei der Bedarfsposition ist nicht angegeben, ob sie in die Summe eingeht. Sie wird nicht mitgezählt.', k, oz);
    if (entfaellt) melde('hinweis', 'position-entfaellt', 'Die Position ist als „entfällt“ gekennzeichnet und zählt nicht zur Summe.', k, oz);

    const position: Position = {
      oz, kurztext,
      langtext: lang.text,
      // Zuschlagsposition: Bezugsbetrag × Prozentsatz
      menge: zahl(k, zuschlag ? 'ITMarkup' : 'Qty', oz),
      einheit: zuschlag ? '%' : wert(k, 'QU'),
      ep: zahl(k, zuschlag ? 'Markup' : 'UP', oz),
      gp: zahl(k, 'IT', oz),
      art,
      pauschal: ja(wert(k, 'LumpSumItem')),
      inSumme: !entfaellt && art !== 'alternativ' && (!kind(k, 'Provis') || provis === 'WithTotal'),
      grundgruppe: serie !== '' ? wert(k, 'ALNGroupNo') || null : null,
      nachlassProzent: zahl(k, 'DiscountPcnt', oz),
      bieterangaben: lang.bieterangaben,
      zeile: k.zeile,
    };

    for (const e of elemente(k))
      if (!BEKANNT_POSITION.has(e.name)) melde('hinweis', 'element-unbekannt', `Das Element „${e.name}“ wird nicht ausgewertet.`, e, oz);

    if (phase !== '84') {
      if (!kurztext) melde('warnung', 'kurztext-fehlt', 'Der Kurztext fehlt.', k, oz);
      if (!zuschlag && position.menge === null && !position.pauschal)
        melde('warnung', 'menge-fehlt', ja(wert(k, 'QtyTBD')) ? 'Die Menge ist vom Bieter anzugeben.' : 'Die Menge fehlt.', k, oz);
      if (!zuschlag && !position.einheit) melde('warnung', 'einheit-fehlt', 'Die Einheit fehlt.', k, oz);
    }
    if (phase === '83') {
      if (position.ep !== null || position.gp !== null) melde('hinweis', 'preis-in-x83', 'Die Position enthält einen Preis, obwohl X83-Dateien keine Preise enthalten sollten.', k, oz);
    } else if (position.ep === null && !entfaellt) {
      melde('warnung', 'ep-fehlt', 'Der Einheitspreis fehlt.', k, oz);
    }
    if (position.nachlassProzent) melde('hinweis', 'nachlass', `Auf die Position ist ein Nachlass von ${position.nachlassProzent.toFixed()} % angegeben.`, k, oz);
    return position;
  };

  const leseSumme = (k: Knoten | undefined, oz: string): Dez | null => {
    const t = kind(k, 'Totals');
    if (!t) return null;
    if (kind(t, 'DiscountPcnt') || kind(t, 'DiscountAmt')) melde('warnung', 'nachlass', 'Für diese Summe ist ein Nachlass angegeben. Geprüft wird die Summe vor Nachlass.', t, oz);
    return zahl(t, 'Total', oz) ?? zahl(t, 'TotalNet', oz);
  };

  const leseBody = (b: Knoten, praefix: string[], tiefe: number, ziel: Gliederung): void => {
    for (const e of elemente(b)) {
      if (e.name === 'BoQCtgy') {
        const nr = [...praefix, e.attr.RNoPart?.trim() ?? ''].filter(Boolean);
        const oz = nr.join('.');
        const g: Gliederung = {
          oz, bezeichnung: leseText(kind(e, 'LblTx')).text.replace(/\n/g, ' '), istLos: losEbenen[tiefe] ?? false,
          hinweise: [], summe: leseSumme(e, oz), untergliederung: [], positionen: [],
        };
        for (const x of elemente(e))
          if (!BEKANNT_GLIEDERUNG.has(x.name)) melde('hinweis', 'element-unbekannt', `Das Element „${x.name}“ wird nicht ausgewertet.`, x, oz);
        for (const unter of kinder(e, 'BoQBody')) leseBody(unter, nr, tiefe + 1, g);
        ziel.untergliederung.push(g);
      } else if (e.name === 'Itemlist') {
        leseBody(e, praefix, tiefe, ziel);
      } else if (e.name === 'Item' || e.name === 'MarkupItem') {
        ziel.positionen.push(lesePosition(e, praefix));
      } else if (e.name === 'Remark' || e.name === 'PerfDescr') {
        const t = text(kind(e, 'Description') ?? e, ziel.oz).text;
        if (t) ziel.hinweise.push(t);
      } else {
        melde('hinweis', 'element-unbekannt', `Das Element „${e.name}“ wird nicht ausgewertet.`, e, ziel.oz);
      }
    }
  };

  const oben: Gliederung = { oz: '', bezeichnung: 'Ohne Titel', istLos: false, hinweise: [], summe: null, untergliederung: [], positionen: [] };
  leseBody(body, [], 0, oben);
  const gliederung = oben.positionen.length > 0
    ? [{ ...oben, untergliederung: [], hinweise: [] }, ...oben.untergliederung]
    : oben.untergliederung;

  const vorbemerkungen = [award, boq, boqInfo]
    .flatMap((k) => kinder(k, 'AddText'))
    .map((k) => text(k, '').text)
    .concat(oben.hinweise)
    .filter(Boolean);

  const dok: LvDokument = {
    phase: phase as Phase, version,
    projektname: wert(wurzel, 'PrjInfo', 'LblPrj') || wert(wurzel, 'PrjInfo', 'NamePrj'),
    lvBezeichnung: wert(boqInfo, 'LblBoQ') || wert(boqInfo, 'Name'),
    ort: wert(award, 'CnstSite', 'Address', 'City') || wert(award, 'CnstSite', 'CnstSiteName'),
    bieter: leseName(kind(award, 'CTR')),
    datum: (wert(boqInfo, 'Date') || wert(wurzel, 'GAEBInfo', 'Date')).slice(0, 10),
    waehrung: wert(award, 'AwardInfo', 'Cur') || wert(wurzel, 'PrjInfo', 'Cur'),
    vorbemerkungen, gliederung, summe: leseSumme(boqInfo, ''), meldungen,
  };

  if (dok.waehrung && dok.waehrung !== 'EUR') melde('fehler', 'waehrung', `Das LV ist in der Währung ${dok.waehrung} angegeben, nicht in Euro.`);
  pruefeOrdnung(dok);
  return dok;
}

function pruefeOrdnung(dok: LvDokument): void {
  const alle = [...flach(dok.gliederung)].map((f) => f.position);
  if (alle.length === 0) dok.meldungen.push({ schwere: 'fehler', code: 'keine-positionen', text: 'Das Leistungsverzeichnis enthält keine Positionen.' });
  const gesehen = new Set<string>();
  for (const p of alle) {
    const s = ozSchluessel(p.oz);
    if (gesehen.has(s)) dok.meldungen.push({ schwere: 'fehler', code: 'oz-doppelt', text: 'Die Ordnungszahl kommt mehrfach vor.', oz: p.oz, zeile: p.zeile });
    gesehen.add(s);
  }
  const gruppen = new Set(alle.filter((p) => p.art === 'grund').map((p) => p.grundgruppe));
  for (const p of alle)
    if (p.art === 'alternativ' && !gruppen.has(p.grundgruppe))
      dok.meldungen.push({ schwere: 'warnung', code: 'grund-fehlt', text: 'Zur Alternativposition gibt es keine Grundposition.', oz: p.oz, zeile: p.zeile });
}

/** Vergleichsform der OZ: Leerzeichen und führende Nullen je Stelle zählen nicht. */
export const ozSchluessel = (oz: string): string =>
  oz.split('.').map((t) => t.trim().toUpperCase().replace(/^0+(?=.)/, '')).join('.');
