import { unzipSync } from 'fflate';
import { elemente, kind, kinder, leseXml, rohtext } from '../gaeb/xmlbaum.ts';
import { ImportFehler } from '../typen.ts';
import { pruefeZahl, type Spalte } from './eingabe.ts';
import { type Haltung, HALTUNG_LEER, type Kanalart, PROFILE, type Verfahren } from './stand.ts';

/** Erkannte Überschriften, verglichen ohne Leerzeichen, Punkte und Einheiten in Klammern. */
const NAMEN: Record<Spalte, string[]> = {
  kanal: ['kanalart', 'system', 'entwässerungsart', 'art'], von: ['von', 'schachtvon', 'schachtoben', 'anfangsschacht', 'vonschacht'], bis: ['bis', 'schachtbis', 'schachtunten', 'endschacht', 'bisschacht'],
  laenge: ['länge', 'laenge', 'haltungslänge'], dn: ['dn', 'nennweite', 'durchmesser'], werkstoff: ['werkstoff', 'material', 'rohrmaterial'],
  tiefeAnfang: ['tiefeanfang', 'tiefevon', 'tiefeoben', 'tiefe1'], tiefeEnde: ['tiefeende', 'tiefebis', 'tiefeunten', 'tiefe2'], anschluesse: ['anschlüsse', 'anschluesse', 'hausanschlüsse', 'anzahlanschlüsse'],
  verfahren: ['verfahren', 'sanierungsverfahren', 'bauweise'], profil: ['profil', 'profilart', 'rohrprofil'], schaden: ['schaden', 'schadensbild', 'schäden'], stillgelegt: ['stillgelegt', 'davonstillgelegt', 'stillgelegteanschlüsse'],
  kurzliner: ['kurzliner', 'anzahlkurzliner'], manschetten: ['manschetten', 'innenmanschetten', 'anzahlmanschetten'], roboter: ['roboter', 'roboterstellen', 'reparaturroboter'],
};
const PFLICHT: Spalte[] = ['von', 'bis', 'laenge'];

function leseCsv(bytes: Uint8Array): string[][] {
  let text: string;
  // Excel speichert CSV oft in der Windows-Zeichenkodierung.
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  const erste = text.split(/\r?\n/).find((z) => z.trim()) ?? '';
  const t = erste.includes(';') ? ';' : erste.includes('\t') ? '\t' : ',';
  const zeilen: string[][] = [[]];
  let feld = '', zitat = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (zitat) { if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else zitat = false; } else feld += c; }
    else if (c === '"' && !feld.trim()) { zitat = true; feld = ''; }
    else if (c === t) { zeilen.at(-1)!.push(feld); feld = ''; }
    else if (c === '\n') { zeilen.at(-1)!.push(feld); feld = ''; zeilen.push([]); }
    else if (c !== '\r') feld += c;
  }
  zeilen.at(-1)!.push(feld);
  return zeilen;
}

const MAX_ENTPACKT = 50_000_000;
/** Liest das erste Tabellenblatt einer Excel-Datei. */
function leseXlsx(bytes: Uint8Array): string[][] {
  let teile: Record<string, Uint8Array>;
  let summe = 0;
  try {
    teile = unzipSync(bytes, { filter: (f) => { if (!/^xl\/(workbook|sharedStrings|worksheets\/[^/]+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(f.name)) return false; summe += f.originalSize; if (summe > MAX_ENTPACKT) throw new ImportFehler('xlsx-gross', 'Die Excel-Datei ist zu groß für eine Haltungsliste.'); return true; } });
  } catch (e) { throw e instanceof ImportFehler ? e : new ImportFehler('xlsx-defekt', 'Die Excel-Datei lässt sich nicht öffnen. Sie ist beschädigt oder mit einem Passwort geschützt.'); }
  const mappe = teile['xl/workbook.xml'] && leseXml(teile['xl/workbook.xml']), bezug = teile['xl/_rels/workbook.xml.rels'] && leseXml(teile['xl/_rels/workbook.xml.rels']);
  const blatt1 = mappe && kinder(kind(mappe, 'sheets'), 'sheet')[0], rid = blatt1 && (blatt1.attr['id'] ?? blatt1.attr['r:id']);
  const ziel = bezug && elemente(bezug).find((x) => x.attr.Id === rid)?.attr.Target;
  const datei = (ziel && teile[`xl/${ziel.replace(/^\/?(xl\/)?/, '')}`]) ?? teile['xl/worksheets/sheet1.xml'];
  if (!datei) throw new ImportFehler('xlsx-leer', 'In der Excel-Datei wurde kein Tabellenblatt gefunden.');
  const texte = teile['xl/sharedStrings.xml'] ? kinder(leseXml(teile['xl/sharedStrings.xml']), 'si').map((s) => [...kinder(s, 't'), ...kinder(s, 'r').flatMap((x) => kinder(x, 't'))].map(rohtext).join('')) : [];
  const aus: string[][] = [];
  for (const z of kinder(kind(leseXml(datei), 'sheetData'), 'row')) {
    const zeile: string[] = [];
    for (const c of kinder(z, 'c')) {
      const spalte = [...(c.attr.r ?? '').replace(/\d/g, '')].reduce((n, b) => n * 26 + b.charCodeAt(0) - 64, 0) - 1;
      const v = rohtext(kind(c, 'v')), art = c.attr.t;
      let w = v;
      if (art === 's') w = texte[Number(v)] ?? '';
      else if (art === 'inlineStr') w = rohtext(kind(c, 'is'));
      // Zahlen stehen in Excel intern mit Punkt; Rundungsreste wie 45.499999999999996 bereinigen.
      else if (!art || art === 'n') w = v && Number.isFinite(Number(v)) ? String(Number(Number(v).toFixed(6))).replace('.', ',') : v;
      zeile[spalte >= 0 ? spalte : zeile.length] = w;
    }
    aus[Number(z.attr.r ?? aus.length + 1) - 1] = Array.from(zeile, (x) => x ?? '');
  }
  return Array.from(aus, (z) => z ?? []);
}

const schluessel = (s: string) => s.toLowerCase().replace(/[([].*?[)\]]/g, '').replace(/[\s._\-:]/g, '').replace(/(?:inm|inmm)$/, '');
const KANAL: [RegExp, Kanalart][] = [[/^(schmutz|sw|s$)/i, 'Schmutzwasser'], [/^(regen|rw|r$|niederschlag)/i, 'Regenwasser']];
// Reihenfolge zählt: „Kurzliner“ ist eine Reparatur.
const VERFAHREN_WORTE: [RegExp, Verfahren][] = [[/reparatur|kurzliner|manschette|roboter|partiell/i, 'Reparatur'], [/liner|lining|schlauch/i, 'Schlauchliner'], [/offen|neubau|erneuerung/i, 'Offene Bauweise']];

/** Alles oder nichts: Bei Fehlern wird nichts übernommen, jede Zeile wird genannt. */
export function leseHaltungsliste(bytes: Uint8Array): Omit<Haltung, 'id'>[] {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ImportFehler('xls-alt', 'Das alte Excel-Format (.xls) wird nicht gelesen. Bitte speichern Sie die Datei als .xlsx oder CSV.');
  const tabelle = bytes[0] === 0x50 && bytes[1] === 0x4b ? leseXlsx(bytes) : leseCsv(bytes);
  const finde = (z: string[]) => new Map((Object.keys(NAMEN) as Spalte[]).flatMap((s) => { const i = z.findIndex((x) => NAMEN[s].includes(schluessel(x))); return i < 0 ? [] : [[s, i] as const]; }));
  const kopf = tabelle.findIndex((z) => { const f = finde(z); return PFLICHT.every((p) => f.has(p)); });
  if (kopf < 0) throw new ImportFehler('haltung-kopf', 'Keine passende Kopfzeile gefunden. Nötig sind mindestens die Spalten Von, Bis und Länge.');
  const spalten = finde(tabelle[kopf]!), fehler: string[] = [], aus: Omit<Haltung, 'id'>[] = [];
  tabelle.forEach((z, i) => {
    if (i <= kopf || z.every((x) => !x.trim())) return;
    const h: Omit<Haltung, 'id'> = { ...HALTUNG_LEER }, feld = (s: Spalte) => (z[spalten.get(s) ?? -1] ?? '').trim();
    // Summenzeile am Ende
    if (!feld('von') && !feld('bis')) return;
    h.von = feld('von'); h.bis = feld('bis'); h.werkstoff = feld('werkstoff');
    const k = feld('kanal');
    if (k) { h.kanal = KANAL.find(([m]) => m.test(k))?.[1] ?? ''; if (!h.kanal) fehler.push(`Zeile ${i + 1}: Kanalart „${k}“ ist unbekannt.`); }
    const v = feld('verfahren'), pr = feld('profil');
    if (v) { const e = VERFAHREN_WORTE.find(([m]) => m.test(v))?.[1]; if (!e) fehler.push(`Zeile ${i + 1}: Verfahren „${v}“ ist unbekannt. Möglich sind Offene Bauweise, Schlauchliner und Reparatur.`); else if (e !== 'Offene Bauweise') h.verfahren = e; }
    if (pr) { const e = PROFILE.find((x) => pr.toLowerCase().startsWith(x.replace('profil', '').toLowerCase())); if (!e) fehler.push(`Zeile ${i + 1}: Profil „${pr}“ ist unbekannt. Möglich sind Kreis, Ei, Maul und Sonderprofil.`); else h.profil = e; }
    if (feld('schaden')) h.schaden = feld('schaden');
    for (const s of ['stillgelegt', 'kurzliner', 'manschetten', 'roboter'] as const) {
      const e = pruefeZahl(s, feld(s));
      if ('fehler' in e) fehler.push(`Zeile ${i + 1}, ${tabelle[kopf]![spalten.get(s)!]}: ${e.fehler}.`); else if (e.wert) h[s] = e.wert;
    }
    for (const s of ['laenge', 'dn', 'tiefeAnfang', 'tiefeEnde', 'anschluesse'] as const) {
      const e = pruefeZahl(s, s === 'dn' ? feld(s).replace(/^DN\s*/i, '') : feld(s));
      if ('fehler' in e) fehler.push(`Zeile ${i + 1}, ${tabelle[kopf]![spalten.get(s)!]}: ${e.fehler}.`); else h[s] = e.wert;
    }
    aus.push(h);
  });
  if (fehler.length) throw new ImportFehler('haltung-werte', `Nichts übernommen. ${fehler.slice(0, 5).join(' ')}${fehler.length > 5 ? ` Und ${fehler.length - 5} weitere Fehler.` : ''}`);
  if (!aus.length) throw new ImportFehler('haltung-leer', 'Die Liste enthält keine Haltungen.');
  return aus;
}
