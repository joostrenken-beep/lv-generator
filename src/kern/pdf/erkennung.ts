import { type Gliederung, type LvDokument, type Meldung, type Position, type Positionsart, ImportFehler } from '../typen.ts';
import { hatPreise, rechneGp } from '../gaeb/summen.ts';
import { ozSchluessel, pruefeOrdnung } from '../ordnung.ts';
import { alsText, Dez, leseDeutscheZahl } from '../zahl.ts';
import { bereinige, bildeZeilen, type PdfSeite, type Zeile } from './zeilen.ts';

export type Feld = 'oz' | 'kurztext' | 'menge' | 'einheit' | 'ep' | 'gp' | 'art';

/** Zahlen als Text mit Dezimalpunkt, damit der Stand speicherbar ist. */
export interface ErkanntePosition {
  id: number; oz: string; kurztext: string; langtext: string;
  menge: string | null; einheit: string; ep: string | null; gp: string | null;
  art: Positionsart; pauschal: boolean; inSumme: boolean;
  /** Fundstelle: erste Seite und senkrechter Bereich dort */
  seite: number; oben: number; unten: number;
  /** OZ der Sammelgruppe, wenn sie sich nicht aus der eigenen OZ ergibt (vom Nutzer zugeordnet) */
  gruppe?: string;
  /** Felder, die der Nutzer noch prüfen muss */
  unsicher: Feld[];
}
export interface ErkannterTitel { oz: string; bezeichnung: string; hinweise: string[]; summe: string | null; seite: number;
  /** Vom Nutzer aus dieser Position ohne Menge gebildete Sammelgruppe; erlaubt das Zurücknehmen */
  ausPosition?: ErkanntePosition;
}
export interface ErkanntesLv {
  projektname: string; bieter: string; datum: string; vorbemerkungen: string[];
  titel: ErkannterTitel[]; positionen: ErkanntePosition[]; summe: string | null; meldungen: Meldung[];
  /** Als Kopf- oder Fußzeile entfernt; Ziffern stehen als # */
  entfernt: string[];
}

const ZAHL = '-?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,\\d+)?';
const PREIS = '-?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+),\\d{2,3}';
const LEER = '[._…]{3,}(?:,[._…]+)?|_{2,}';
const NUR_EP = 'nur\\s+(?:EP|Einh(?:eits|\\.)?-?\\s?-?(?:Pr(?:eis|\\.)?))\\.?';
const EINHEIT = [
  'm[23²³]?(?:x|\\*|·)?(?:Wo|Mt|Mo|d|h)', 'St(?:ck|k)?(?:x|\\*|·)?(?:Wo|Mt|Mo|d|h)', 'm[²³]', 'm[23]', 'lfd?\\.?\\s?m', 'qm', 'cbm', 'km', 'cm', 'mm', 'm',
  'Stück', 'Stck\\.?', 'Stk\\.?', 'St\\.?', 'psch\\.?', 'pausch(?:al)?\\.?', 'PA', 'Std\\.?', 'Stunden?', 'h', 'Tage?', 'd', 'Wochen?', 'Wo', 'KW', 'Monate?', 'Mt', 'Mon\\.?',
  'to', 't', 'kg', 'g', 'ltr\\.?', 'l', 'ha', 'kWh', 'Satz', 'Paar', 'Fuhre', 'Einsatz', 'EP',
].join('|');
const PAUSCHAL = /^(psch|pausch|PA$)/i;

const MENGENZEILE = new RegExp(`(?:^|\\s)(${ZAHL})\\s*(${EINHEIT})(?=\\s|$)(?:\\s+(${PREIS}|${LEER}))?(?:\\s+(${PREIS}|${LEER}|${NUR_EP}))?\\s*$`, 'i');
const PAUSCHALZEILE = new RegExp(`(?:^|\\s)(psch\\.?|pausch(?:al)?\\.?)(?:\\s+(${PREIS}|${LEER}))(?:\\s+(${PREIS}|${LEER}|${NUR_EP}))?\\s*$`, 'i');
const ZUSCHLAG = new RegExp(`(${ZAHL})\\s*%\\s*(?:auf|von)\\s*(${PREIS})(?:\\s+(${PREIS}))?\\s*$`, 'i');
const EP_MARKE = new RegExp(`(?:^|\\s)(?:EP|Einheitspreis|Einh\\.?-?Preis|E-Preis)\\s*:?\\s*(${PREIS})(?=\\s|$)`, 'i');
const GP_MARKE = new RegExp(`(?:^|\\s)(?:GP|Gesamtpreis|Gesamtbetrag|G-Preis)\\s*:?\\s*(${PREIS})(?=\\s|$)`, 'i');
const BETRAG_ENDE = new RegExp(`(?:^|\\s)(${PREIS})\\s*$`);

const OZ = /^(\d{1,5}[A-Za-z]?(?:\s?\.\s?\d{1,5}[A-Za-z]?)*)\.?(?=\s|$)/;
const GLIEDERUNGSWORT = /^(Los|Titel|Untertitel|Hauptabschnitt|Unterabschnitt|Abschnitt|Abschn\.|Bereich|Gewerk|Kapitel)\s*:?\s+(?=\d)/i;
const SUMME = /^(Titelsumme|Endsumme|Gesamtsumme|Gesamtbetrag|Angebotssumme|Auftragssumme|Nettosumme|Netto(?=\s|$)|LV-?Summe|Summe|Gesamt(?=\s|:))/i;
const STEUER = /(mwst|ust\b|umsatzsteuer|mehrwertsteuer|brutto)/i;
const ZUSAMMENSTELLUNG = /^(Zusammenstellung|Zusammenfassung|Titelzusammenstellung|Summenblatt)\b/i;

const ohneWaehrung = (s: string) => s.replace(/(^|\s)(EUR|€|Euro)(?=\s|$)/g, ' ').replace(/(\d)\s?€/g, '$1').replace(/\s+/g, ' ').trim();
const alsZahl = (s: string | undefined) => (s === undefined ? null : alsText(leseDeutscheZahl(s)));

/** Lehnt PDF ohne brauchbare Textebene ab. Texterkennung gehört nicht zu dieser Version. */
export function pruefeTextebene(seiten: PdfSeite[]): Meldung[] {
  const laenge = seiten.map((s) => s.stuecke.reduce((n, t) => n + t.text.trim().length, 0));
  const gesamt = laenge.reduce((a, b) => a + b, 0);
  if (gesamt < 20 * seiten.length)
    throw new ImportFehler('pdf-ohne-text', 'Das PDF enthält keinen lesbaren Text, vermutlich ist es ein Scan. Texterkennung ist in dieser Version nicht enthalten. Bitte verwenden Sie die GAEB-Datei oder ein PDF, das direkt aus dem AVA-Programm erzeugt wurde.');
  const alles = seiten.flatMap((s) => s.stuecke.map((t) => t.text)).join('');
  const unlesbar = (alles.match(/[\u0000-\u0008\u000e-\u001f\ue000-\uf8ff\ufffd]/g) ?? []).length;
  if (unlesbar > alles.length * 0.1)
    throw new ImportFehler('pdf-zeichen', 'Der Text im PDF ist so gespeichert, dass sich die Zeichen nicht zuordnen lassen. Bitte verwenden Sie die GAEB-Datei oder ein anders erzeugtes PDF.');
  return laenge.flatMap((n, i) => (n < 20 && seiten[i]!.bilder
    ? [{ schwere: 'fehler' as const, code: 'pdf-seite-ohne-text', text: `Seite ${i + 1} enthält nur ein Bild und keinen lesbaren Text. Positionen auf dieser Seite fehlen.` }] : []));
}

interface Mengenfund { menge: string | null; einheit: string; ep: string | null; gp: string | null; nurEp: boolean; punkte: number; von: number; unklar: boolean }

function sucheMenge(z: Zeile): Mengenfund | null {
  const t = ohneWaehrung(z.text);
  const m = t.match(MENGENZEILE);
  if (m) {
    const [, menge = '', einheit = '', p1, p2] = m;
    const nurEp = !!p2 && /^nur/i.test(p2);
    const eigenesSegment = m.index === 0 || z.segmente.some((s) => s.text.startsWith(menge) && s !== z.segmente[0]);
    return {
      menge: alsZahl(menge), einheit, ep: alsZahl(p1), gp: nurEp ? null : alsZahl(p2), nurEp,
      punkte: (p1 ? 2 : 0) + (p2 ? 2 : 0) + (eigenesSegment ? 1 : 0), von: m.index!,
      // „1.234“ ohne Komma kann 1234 oder 1,234 bedeuten.
      unklar: /^\d{1,3}\.\d{3}$/.test(menge),
    };
  }
  const p = t.match(PAUSCHALZEILE);
  if (!p) return null;
  const nurEp = !!p[3] && /^nur/i.test(p[3]);
  return { menge: null, einheit: p[1]!, ep: alsZahl(p[2]), gp: nurEp ? null : alsZahl(p[3]), nurEp, punkte: 3, von: p.index!, unklar: false };
}

interface Kopf { teile: string[]; rest: string; x: number; mitWort: boolean }

function leseKopf(z: Zeile): Kopf | null {
  const wort = z.text.match(GLIEDERUNGSWORT);
  const t = wort ? z.text.slice(wort[0].length) : z.text;
  const m = t.match(OZ);
  if (!m) return null;
  return { teile: m[1]!.split('.').map((s) => s.trim()), rest: t.slice(m[0].length).trim(), x: z.segmente[0]!.x, mitWort: !!wort };
}

/** Häufigster Wert; bei Gleichstand der erste. */
function haeufigster<T>(werte: T[]): T | undefined {
  const n = new Map<T, number>();
  for (const w of werte) n.set(w, (n.get(w) ?? 0) + 1);
  return [...n].reduce<[T, number] | undefined>((a, b) => (a && a[1] >= b[1] ? a : b), undefined)?.[0];
}

export function erkenneLv(seiten: PdfSeite[], dateiname: string): ErkanntesLv {
  const meldungen: Meldung[] = [...pruefeTextebene(seiten)];
  const { zeilen, entfernt } = bereinige(seiten);

  // 1. Ordnungszahlen: linke Spalte und Tiefe aus den mehrstelligen Kandidaten ableiten.
  const koepfe = zeilen.map((z) => (SUMME.test(z.text) ? null : leseKopf(z)));
  const ende = zeilen.findIndex((z, i) => i > zeilen.length / 3 && ZUSAMMENSTELLUNG.test(z.text));
  const grenze = ende < 0 ? zeilen.length : ende;
  const mehr = koepfe.slice(0, grenze).filter((k): k is Kopf => !!k && !k.mitWort && k.teile.length >= 2);
  const spalte = haeufigster(mehr.map((k) => Math.round(k.x / 3)));
  const inSpalte = (k: Kopf) => spalte !== undefined && Math.abs(k.x - spalte * 3) <= 6;
  // Sammelgruppen und LVs mit unterschiedlich tiefer Gliederung: Welche Nummern haben eine eigene Mengenzeile,
  // und welche stehen über solchen Nummern?
  const kandidat = (k: Kopf | null | undefined): k is Kopf => !!k && !k.mitWort && k.teile.length >= 2 && inSpalte(k);
  const eigeneMenge = (i: number) => {
    for (let j = i; j < grenze && (j === i || !kandidat(koepfe[j])); j++) if ((sucheMenge(zeilen[j]!)?.punkte ?? 0) >= 1) return true;
    return false;
  };
  const uebergeordnet = new Set<string>();
  for (let i = 0; i < grenze; i++) {
    const k = koepfe[i];
    if (kandidat(k) && eigeneMenge(i)) for (let n = 1; n < k.teile.length; n++) uebergeordnet.add(ozSchluessel(k.teile.slice(0, n).join('.')));
  }
  // Übliche Tiefe: maßgebend sind Nummern mit eigener Menge, ersatzweise alle.
  const tiefe = haeufigster(koepfe.slice(0, grenze).flatMap((k, i) => (kandidat(k) && eigeneMenge(i) ? [k.teile.length] : [])))
    ?? haeufigster(mehr.filter(inSpalte).map((k) => k.teile.length)) ?? 0;
  // Reine Nummern („10“, „20“) als Positionsnummern kommen vor, sind aber ohne Titel nicht sicher zu trennen.
  if (tiefe === 0) throw new ImportFehler('pdf-keine-oz', 'Im PDF wurden keine Ordnungszahlen gefunden. Das Layout wird nicht erkannt. Bitte verwenden Sie die GAEB-Datei oder senden Sie den Diagnosebericht.');

  const vollstaendig = new Set<string>();
  koepfe.slice(0, grenze).forEach((k) => { if (k && inSpalte(k) && k.teile.length === tiefe) for (let n = 1; n < tiefe; n++) vollstaendig.add(ozSchluessel(k.teile.slice(0, n).join('.'))); });

  let letzter: string[] = [];
  const vergleiche = (a: string[], b: string[]) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (parseInt(a[i] ?? '-1', 10)) - (parseInt(b[i] ?? '-1', 10)) || (a[i] ?? '').localeCompare(b[i] ?? '');
      if (d) return d;
    }
    return 0;
  };
  const gilt = (k: Kopf, i: number): 'position' | 'titel' | null => {
    if (!inSpalte(k) && !k.mitWort) return null;
    const s = ozSchluessel(k.teile.join('.'));
    // Nummer ohne eigene Menge, unter der weitere Positionen stehen: Sammelgruppe.
    if (kandidat(k) && k.teile.length >= tiefe && k.rest !== '' && uebergeordnet.has(s) && !eigeneMenge(i) && vergleiche(k.teile, letzter) > 0) return 'titel';
    // Abweichende Tiefe: nur mit eigener Menge, in aufsteigender Folge, unter bekanntem Titel und nicht mitten in einer
    // Position, deren Menge noch fehlt. Sonst ist es eine Aufzählung im Langtext.
    if (kandidat(k) && k.teile.length !== tiefe && !(k.teile.length < tiefe && uebergeordnet.has(s))) {
      const eltern = k.teile.slice(0, -1).join('.');
      const bekannt = titel.get(ozSchluessel(eltern))?.oz === eltern || ozSchluessel(letzter.slice(0, k.teile.length - 1).join('.')) === ozSchluessel(eltern);
      const fertig = ziel.art !== 'pos' || ziel.z.some((z) => (sucheMenge(z)?.punkte ?? 0) >= 1);
      if (bekannt && fertig && eigeneMenge(i) && vergleiche(k.teile, letzter) > 0) return 'position';
    }
    if (k.teile.length === tiefe && !k.mitWort) {
      const datum = k.teile.length === 3 && /^(19|20)\d\d$/.test(k.teile[2]!) && +k.teile[1]! <= 12;
      const gleicherTitel = ozSchluessel(k.teile.slice(0, -1).join('.')) === ozSchluessel(letzter.slice(0, tiefe - 1).join('.'));
      if (datum && !gleicherTitel) return null;
      // Rückwärts springende Nummern sind meist Aufzählungen im Langtext. Mit Mengenzeile dennoch übernehmen.
      if (vergleiche(k.teile, letzter) <= 0 && !blockHatMenge(i)) return null;
      return 'position';
    }
    if (k.teile.length < tiefe && k.rest !== '' && (k.mitWort || vollstaendig.has(s) || uebergeordnet.has(s))) {
      // „3 Stück liefern“ im Text ist kein Titel: Nummer muss zur Reihenfolge passen.
      if (!k.mitWort && letzter.length && vergleiche(k.teile, letzter.slice(0, k.teile.length)) < 0) return null;
      if (!k.mitWort && k.teile.length === 1 && titel.has(ozSchluessel(k.teile[0]!))) return null;
      return 'titel';
    }
    return null;
  };
  const blockHatMenge = (i: number) => {
    for (let j = i; j < grenze && (j === i || !(koepfe[j] && inSpalte(koepfe[j]!) && koepfe[j]!.teile.length === tiefe)); j++)
      if ((sucheMenge(zeilen[j]!)?.punkte ?? 0) >= 2) return true;
    return false;
  };

  // 2. Zeilen den Titeln und Positionen zuordnen.
  const titel = new Map<string, ErkannterTitel>();
  const positionen: { kopf: Kopf; zeilen: Zeile[] }[] = [];
  const vor: string[] = [];
  let ziel: { art: 'vor' } | { art: 'titel'; t: ErkannterTitel } | { art: 'pos'; z: Zeile[] } | { art: 'nichts' } = { art: 'vor' };
  let summe: string | null = null, steuerGesehen = false;

  const merkeSumme = (z: Zeile): boolean => {
    if (!SUMME.test(z.text) && !STEUER.test(z.text)) return false;
    if (STEUER.test(z.text) && !/netto|ohne/i.test(z.text)) { if (!BETRAG_ENDE.test(ohneWaehrung(z.text))) return false; steuerGesehen = true; return true; }
    const t = ohneWaehrung(z.text);
    const betrag = t.match(BETRAG_ENDE);
    const rest = t.replace(SUMME, '').replace(/^\s*:?\s*/, '').replace(GLIEDERUNGSWORT, '').replace(BETRAG_ENDE, '').trim();
    const nr = rest.match(OZ)?.[1]?.split('.').map((s) => s.trim());
    const wert = betrag ? alsZahl(betrag[1]) : null;
    if (nr) {
      const g = titel.get(ozSchluessel(nr.join('.')));
      if (g && wert) g.summe ??= wert;
      return !!g || !!betrag || new RegExp(`(${LEER})\\s*$`).test(t);
    }
    if (!betrag && !new RegExp(`(${LEER})\\s*$`).test(t)) return false;
    const g = [...titel.values()].reverse().find((x) => rest && x.bezeichnung.toLowerCase() === rest.toLowerCase());
    if (g) { if (wert) g.summe ??= wert; return true; }
    if (wert && !steuerGesehen && (summe === null || /netto/i.test(t))) summe = wert;
    return true;
  };

  zeilen.forEach((z, i) => {
    if (i >= grenze) {
      if (merkeSumme(z)) return;
      const k = koepfe[i], b = ohneWaehrung(z.text).match(BETRAG_ENDE);
      const g = k && titel.get(ozSchluessel(k.teile.join('.')));
      if (g && b) g.summe ??= alsZahl(b[1]);
      return;
    }
    if (merkeSumme(z)) { ziel = { art: 'nichts' }; return; }
    const k = koepfe[i];
    const art = k ? gilt(k, i) : null;
    if (k && art === 'titel') {
      const oz = k.teile.join('.'), s = ozSchluessel(oz);
      // Bei Seitenwechsel wiederholte Titelzeile: laufende Position nicht unterbrechen.
      if (titel.has(s)) return;
      const b = ohneWaehrung(k.rest).match(BETRAG_ENDE);
      const t: ErkannterTitel = { oz, bezeichnung: b ? ohneWaehrung(k.rest).slice(0, b.index).trim() : k.rest, hinweise: [], summe: b ? alsZahl(b[1]) : null, seite: z.seite };
      titel.set(s, t);
      ziel = { art: 'titel', t };
      return;
    }
    if (k && art === 'position') {
      letzter = k.teile;
      const block = { kopf: k, zeilen: [z] };
      positionen.push(block);
      ziel = { art: 'pos', z: block.zeilen };
      return;
    }
    if (ziel.art === 'vor') vor.push(z.text);
    else if (ziel.art === 'titel') ziel.t.hinweise.push(z.text);
    else if (ziel.art === 'pos') ziel.z.push(z);
  });

  // 3. Lage der Preisspalten, um einzelne Preise zuordnen zu können.
  const gpRand = haeufigster(positionen.flatMap((p) => p.zeilen).filter((z) => (sucheMenge(z)?.gp ?? null) !== null).map((z) => Math.round(z.segmente.at(-1)!.x2 / 4)));

  // 4. Felder je Position.
  const textNachMenge: string[] = [];
  const erkannt = positionen.map(({ kopf, zeilen: zs }, n): ErkanntePosition => {
    const unsicher = new Set<Feld>();
    const oz = kopf.teile.join('.');
    const ohneKopf = zs.map((z, j) => (j === 0 ? kopf.rest : z.text));
    let bester = -1, fund: Mengenfund | null = null, mehrere = 0;
    zs.forEach((z, j) => {
      const f = sucheMenge(j === 0 ? { ...z, text: kopf.rest, segmente: z.segmente.slice(z.segmente[0]!.text === z.segmente[0]!.text.match(OZ)?.[0] ? 1 : 0) } : z);
      if (!f) return;
      if (f.punkte >= 3) mehrere++;
      if (f.punkte >= 1 && (!fund || f.punkte >= fund.punkte)) { fund = f; bester = j; }
    });
    const f = fund as Mengenfund | null;
    if (mehrere > 1) meldungen.push({ schwere: 'warnung', code: 'pdf-mehrere-mengen', oz, text: 'In diesem Abschnitt stehen mehrere Mengenangaben. Möglicherweise wurde eine Ordnungszahl nicht erkannt.' });

    let { menge, einheit, ep, gp } = f ?? { menge: null, einheit: '', ep: null, gp: null };
    let art: Positionsart = 'normal', inSumme = true;
    const textzeilen: { t: string; schrift: string }[] = [];
    let nachMenge = false;
    zs.forEach((z, j) => {
      let t = ohneKopf[j]!;
      if (j === bester && f) {
        // Einheit und Preise abschneiden, Text davor behalten.
        const o = ohneWaehrung(t), m = o.match(MENGENZEILE) ?? o.match(PAUSCHALZEILE);
        t = m ? o.slice(0, m.index).trim() : t;
      }
      const zu = ohneWaehrung(t).match(ZUSCHLAG);
      if (zu && !f) { art = 'zuschlag'; ep = alsZahl(zu[1]); menge = alsZahl(zu[2]); gp = alsZahl(zu[3]); einheit = '%'; return; }
      const e = ohneWaehrung(t).match(EP_MARKE), g = ohneWaehrung(t).match(GP_MARKE);
      if (e || g) { if (e) ep ??= alsZahl(e[1]); if (g) gp ??= alsZahl(g[1]); return; }
      if (t) textzeilen.push({ t, schrift: z.schrift });
      if (t && f && bester > 0 && j > bester) nachMenge = true;
    });
    if (nachMenge) textNachMenge.push(oz);

    // Kurztext: erste Zeile und Folgezeilen in derselben, abweichenden Schrift (z. B. fett).
    const erste = textzeilen[0];
    let kurzEnde = Math.min(1, textzeilen.length);
    if (erste && textzeilen.some((x) => x.schrift !== erste.schrift))
      while (kurzEnde < Math.min(4, textzeilen.length) && textzeilen[kurzEnde]!.schrift === erste.schrift) kurzEnde++;
    const kurztext = textzeilen.slice(0, kurzEnde).map((x) => x.t).join(' ');
    const alles = textzeilen.map((x) => x.t).join('\n');

    if (art === 'normal') {
      if (/\b(Bedarfs|Eventual)position\b/i.test(alles)) { art = 'bedarf'; unsicher.add('art'); inSumme = /mit\s+(Gesamt|GP|GB)/i.test(alles) || (gp !== null && !f?.nurEp); }
      else if (/\b(Alternativ|Wahl)position\b/i.test(alles)) { art = 'alternativ'; inSumme = false; unsicher.add('art'); }
      else if (/\bGrundposition\b/i.test(alles)) { art = 'grund'; unsicher.add('art'); }
      else if (f?.nurEp) { art = 'bedarf'; inSumme = false; unsicher.add('art'); }
      else if (/^(h|Std|Stunde)/i.test(einheit) && /stundenlohn/i.test([...titel.values()].filter((t) => ozSchluessel(oz).startsWith(ozSchluessel(t.oz) + '.')).map((t) => t.bezeichnung).join(' '))) { art = 'stundenlohn'; unsicher.add('art'); }
    }

    const pauschal = PAUSCHAL.test(einheit);
    if (pauschal && menge === null) { menge = '1'; unsicher.add('menge'); }
    // Nur ein Preis: über die Lage der Spalte entscheiden.
    if (f && ep !== null && gp === null && !f.nurEp && gpRand !== undefined && Math.abs(zs[bester]!.segmente.at(-1)!.x2 / 4 - gpRand) <= 1.5) { gp = ep; ep = null; }
    if (f?.unklar) unsicher.add('menge');
    if (!kurztext) unsicher.add('kurztext');
    if (menge === null) unsicher.add('menge');
    if (!einheit) unsicher.add('einheit');
    return { id: n + 1, oz, kurztext, langtext: textzeilen.slice(kurzEnde).map((x) => x.t).join('\n'), menge, einheit, ep, gp, art, pauschal, inSumme,
      seite: zs[0]!.seite, oben: zs[0]!.y - zs[0]!.hoehe - 1, unten: Math.max(...zs.filter((z) => z.seite === zs[0]!.seite).map((z) => z.y)) + 4, unsicher: [...unsicher] };
  });

  // Schließen die Positionen sonst mit der Mengenzeile ab, ist Text danach auffällig.
  if (erkannt.length >= 4 && textNachMenge.length <= erkannt.length * 0.3)
    for (const oz of textNachMenge) meldungen.push({ schwere: 'warnung', code: 'pdf-text-nach-menge', oz, text: 'Nach der Mengenzeile folgt noch Text. Er steht jetzt im Langtext, könnte aber eine Überschrift ohne Nummer für die folgenden Positionen sein.' });

  // 5. Preise gegenprüfen. Geht Menge × EP = GP auf, gelten die drei Zahlen als sicher.
  const mitPreisen = erkannt.some((p) => p.ep !== null || p.gp !== null);
  for (const p of erkannt) if (mitPreisen) {
    const s = new Set(p.unsicher);
    if (p.ep === null) s.add('ep');
    if (p.gp === null && p.inSumme) s.add('gp');
    if (p.ep !== null && p.gp !== null && p.menge !== null) {
      const soll = rechneGp(alsPosition(p));
      if (soll!.minus(p.gp).abs().gt('0.01')) { s.add('menge'); s.add('ep'); s.add('gp'); } else s.delete('menge');
    }
    p.unsicher = [...s];
  }

  const marke = (re: RegExp) => { for (const s of seiten.slice(0, 2)) for (const z of bildeKopfzeilen(s)) { const m = z.match(re); if (m) return m[1]!.trim(); } return ''; };
  const dat = marke(/\b(?:Datum|Stand|Submission|Angebot vom)\s*:?\s*(\d{1,2}\.\d{1,2}\.\d{4})/i).split('.');
  return {
    projektname: marke(/^(?:Projekt|Bauvorhaben|BV|Bauma(?:ß|ss)nahme|Ma(?:ß|ss)nahme)\s*:\s*(.+)$/i) || dateiname.replace(/\.pdf$/i, ''),
    bieter: marke(/^(?:Bieter|Auftragnehmer|AN)\s*:\s*(.+)$/i),
    datum: dat.length === 3 ? `${dat[2]}-${dat[1]!.padStart(2, '0')}-${dat[0]!.padStart(2, '0')}` : '',
    vorbemerkungen: vor.length ? [vor.join('\n')] : [], titel: [...titel.values()], positionen: erkannt, summe, meldungen, entfernt,
  };
}

const bildeKopfzeilen = (s: PdfSeite): string[] => bereinige([s]).zeilen.map((z) => z.text);

const dez = (s: string | null) => (s === null ? null : new Dez(s));

function alsPosition(p: ErkanntePosition): Position {
  return { oz: p.oz, kurztext: p.kurztext, langtext: p.langtext, menge: dez(p.menge), einheit: p.einheit, ep: dez(p.ep), gp: dez(p.gp), art: p.art,
    pauschal: p.pauschal, inSumme: p.inSumme, grundgruppe: null, nachlassProzent: null, bieterangaben: [], seite: p.seite };
}

const FELDNAME: Record<Feld, string> = { oz: 'Ordnungszahl', kurztext: 'Kurztext', menge: 'Menge', einheit: 'Einheit', ep: 'Einheitspreis', gp: 'Gesamtpreis', art: 'Positionsart' };
export const feldnamen = (f: Feld[]) => f.map((x) => FELDNAME[x]).join(', ');

const elternOz = (oz: string) => oz.split('.').slice(0, -1).join('.');

/** Ohne Menge und Preis, danach folgen im selben Titel Positionen mit Menge: vermutlich eine Sammelgruppe. */
export function koennteGruppeSein(e: ErkanntesLv, p: ErkanntePosition): boolean {
  if (p.menge !== null || p.ep !== null || p.gp !== null || p.gruppe) return false;
  const n = e.positionen[e.positionen.indexOf(p) + 1];
  return !!n && n.menge !== null && ozSchluessel(elternOz(n.oz)) === ozSchluessel(elternOz(p.oz));
}

/** Macht aus einer Position eine Sammelgruppe und ordnet ihr die folgenden Positionen bis zur nächsten ohne Menge zu. */
export function alsGruppe(e: ErkanntesLv, p: ErkanntePosition): ErkanntesLv {
  const i = e.positionen.indexOf(p), titel = ozSchluessel(elternOz(p.oz));
  let ende = i + 1;
  while (ende < e.positionen.length) {
    const q = e.positionen[ende]!;
    if (q.menge === null || q.gruppe || ozSchluessel(elternOz(q.oz)) !== titel) break;
    ende++;
  }
  return {
    ...e,
    titel: [...e.titel, { oz: p.oz, bezeichnung: p.kurztext, hinweise: p.langtext ? [p.langtext] : [], summe: null, seite: p.seite, ausPosition: p }],
    positionen: e.positionen.flatMap((q, j) => (j === i ? [] : [j > i && j < ende ? { ...q, gruppe: p.oz } : q])),
  };
}

export function gruppeAufloesen(e: ErkanntesLv, t: ErkannterTitel): ErkanntesLv {
  if (!t.ausPosition) return e;
  const i = e.positionen.findIndex((q) => q.gruppe === t.oz);
  const positionen = e.positionen.map((q) => { if (q.gruppe !== t.oz) return q; const { gruppe: _, ...rest } = q; return rest; });
  const j = i >= 0 ? i : positionen.findIndex((q) => q.seite > t.seite);
  return { ...e, titel: e.titel.filter((x) => x !== t), positionen: positionen.toSpliced(j < 0 ? positionen.length : j, 0, t.ausPosition) };
}

/** Baut aus dem (korrigierten) Erkennungsstand ein LV-Dokument für Prüfung und Speicherung. */
export function baueDokument(e: ErkanntesLv): LvDokument {
  const dok: LvDokument = {
    phase: 'pdf', version: '', projektname: e.projektname, lvBezeichnung: '', ort: '', bieter: e.bieter, datum: e.datum, waehrung: 'EUR',
    vorbemerkungen: e.vorbemerkungen, gliederung: [], summe: dez(e.summe), meldungen: [...e.meldungen],
  };
  const titel = new Map(e.titel.map((t) => [ozSchluessel(t.oz), t]));
  const knoten = new Map<string, Gliederung>();
  const hole = (teile: string[]): Gliederung => {
    const s = ozSchluessel(teile.join('.'));
    const da = knoten.get(s);
    if (da) return da;
    const t = titel.get(s);
    const g: Gliederung = { oz: teile.join('.'), bezeichnung: t?.bezeichnung ?? (teile.length ? '' : 'Ohne Titel'), istLos: /^los\b/i.test(t?.bezeichnung ?? ''),
      hinweise: t?.hinweise.length ? [t.hinweise.join('\n')] : [], summe: dez(t?.summe ?? null), untergliederung: [], positionen: [] };
    if (!t && teile.length) dok.meldungen.push({ schwere: 'warnung', code: 'pdf-titel-fehlt', oz: g.oz, text: 'Die Bezeichnung des Titels wurde im PDF nicht gefunden.' });
    knoten.set(s, g);
    (teile.length > 1 ? hole(teile.slice(0, -1)).untergliederung : dok.gliederung).push(g);
    return g;
  };
  const teile = (oz: string) => oz.split('.').map((x) => x.trim()).filter(Boolean);
  for (const t of e.titel) hole(teile(t.oz));
  for (const p of e.positionen) {
    hole(teile(p.gruppe ?? '').length ? teile(p.gruppe!) : teile(p.oz).slice(0, -1)).positionen.push(alsPosition(p));
    if (p.unsicher.length) dok.meldungen.push({ schwere: 'warnung', code: 'pdf-unsicher', oz: p.oz, text: `Nicht bestätigt: ${feldnamen(p.unsicher)}.` });
  }
  if (hatPreise(dok))
    for (const p of e.positionen) if (p.ep === null) dok.meldungen.push({ schwere: 'warnung', code: 'ep-fehlt', oz: p.oz, text: 'Der Einheitspreis fehlt.' });
  pruefeOrdnung(dok);
  // Grundgruppen lassen sich aus dem PDF nicht zuordnen, die Meldung wäre nicht belastbar.
  dok.meldungen = dok.meldungen.filter((m) => m.code !== 'grund-fehlt');
  return dok;
}

/** Diagnosebericht ohne Inhalte: je Zeile nur Art und Lage der Bestandteile. */
export function pdfDiagnose(seiten: PdfSeite[], erkannt: ErkanntesLv | null, fehler?: string): string {
  const z = ['Diagnosebericht LV-Generator (PDF)', 'Enthält keine Texte, Preise, Namen oder Ordnungszahlen aus dem LV.', '', `Seiten: ${seiten.length}`];
  if (fehler) z.push(`Abbruch: ${fehler}`);
  if (erkannt) {
    const un = new Map<string, number>();
    erkannt.positionen.flatMap((p) => p.unsicher).forEach((f) => un.set(f, (un.get(f) ?? 0) + 1));
    z.push(`Titel: ${erkannt.titel.length}, Positionen: ${erkannt.positionen.length}, Gesamtsumme gefunden: ${erkannt.summe ? 'ja' : 'nein'}`);
    z.push(`Unsichere Felder: ${[...un].map(([f, n]) => `${f} ${n}`).join(', ') || 'keine'}`);
  }
  const art = (s: string) => {
    const o = ohneWaehrung(s);
    if (new RegExp(`^${PREIS}$`).test(o)) return 'Betrag';
    if (new RegExp(`^${ZAHL}$`).test(o)) return 'Zahl';
    if (new RegExp(`^(${LEER})$`).test(o)) return 'Punkte';
    if (new RegExp(`^(${EINHEIT})$`, 'i').test(o)) return 'Einheit';
    if (SUMME.test(o)) return 'Summe';
    const k = o.match(OZ);
    if (k && k[1]!.includes('.')) return `OZ${k[1]!.split('.').length}${o.length > k[0].length ? '+Text' : ''}`;
    if (sucheMenge({ text: o, segmente: [{ text: o, x: 0, x2: 0 }], seite: 1, y: 0, hoehe: 1, schrift: '' })) return 'Mengenzeile';
    return 'Text';
  };
  z.push('', 'Aufbau der ersten Seiten (senkrechte Lage: Art@waagerechte Lage):');
  const roh = seiten.slice(0, 4).flatMap((s, i) => [`Seite ${i + 1} (${Math.round(s.breite)} × ${Math.round(s.hoehe)})`,
    ...bildeZeilen(s, i + 1).map((l) => `  ${Math.round(l.y)}: ${l.segmente.map((x) => `${art(x.text)}@${Math.round(x.x)}-${Math.round(x.x2)}`).join('  ')}`)]);
  return [...z, ...roh].join('\n');
}
