import { parseDocument } from 'yaml';
import { RegelFehler, type Suchwort, suchwort } from '../katalog/regeln.ts';
import { Dez } from '../zahl.ts';
import type { Bedingung, Frage } from './fragen.ts';
import { VERFAHREN, type Verfahren } from './stand.ts';
import { type Formel, leseFormel, namen } from './formel.ts';

export interface Wert { name: string; wert: Dez; einheit: string; text: string }
export type Teil = 'nennweite' | 'werkstoff' | 'tiefenstufe' | 'profil';
export interface Leistung {
  id: string; titel: string; text: string; einheit: string; fuer: Verfahren[]; je: 'projekt' | 'haltung' | 'schacht' | 'anschluss'; mitAnschluss: boolean; einmal: boolean; teile: Teil[];
  menge: Formel; nur: Formel | null; wenn: Bedingung | null; merkmale: Record<string, string>; suche: Suchwort[]; nicht: Suchwort[]; grund: string;
}
export interface Regelwerk {
  status: string; fragen: Frage[]; werte: Wert[]; tiefenstufen: Dez[];
  groessen: { name: string; formel: Formel }[]; anschluss: { name: string; formel: Formel }[]; leistungen: Leistung[];
}

/** Vom Programm gebildete Angaben, die Regeln und Formeln zusätzlich nutzen dürfen. */
const ABGELEITET = ['oberbau', 'einbauanteil', 'bauzeit', 'laenge_gesamt', 'anschluesse'];
const HALTUNG = ['laenge', 'dn', 'tiefe_anfang', 'tiefe_ende', 'haltung_anschluesse', 'stillgelegt', 'kurzliner', 'manschetten', 'roboter'];
/** Angaben aus der Haltungsliste, siehe mitVerfahren */
const ANGABEN: Record<string, readonly string[]> = { verfahren: VERFAHREN, kombiniert: ['ja', 'nein'] };
const BEREICHE_JE = ['projekt', 'haltung', 'schacht', 'anschluss'];

type T = Record<string, unknown>;
const lies = (yaml: string, datei: string): T => {
  const d = parseDocument(yaml), f = d.errors[0];
  if (f) throw new RegelFehler(`${datei}: Schreibfehler in Zeile ${f.linePos?.[0].line ?? '?'}.`);
  return d.toJS() as T;
};
const text = (x: unknown) => (x === undefined || x === null ? '' : x === true ? 'ja' : x === false ? 'nein' : String(x));
const liste = (x: unknown): string[] => (x === undefined ? [] : Array.isArray(x) ? x.map(text) : [text(x)]);
const bedingung = (x: unknown): Bedingung | null => (x ? Object.fromEntries(Object.entries(x as T).map(([k, v]) => [k, liste(v)])) : null);

export function leseRegelwerk(fragenYaml: string, mengenYaml: string, leistungenYaml: string): Regelwerk {
  const f = lies(fragenYaml, 'fragen.yaml'), m = lies(mengenYaml, 'mengen.yaml'), l = lies(leistungenYaml, 'leistungen.yaml');
  const fragen = (f.abschnitte as { name: string; wenn?: T; fragen: T[] }[]).flatMap((a) => a.fragen.map((q): Frage => ({
    id: text(q.id), text: text(q.text), typ: text(q.typ) as Frage['typ'], optionen: liste(q.optionen), einheit: text(q.einheit), hilfe: text(q.hilfe),
    annahme: q.annahme === undefined ? null : text(q.annahme), wenn: bedingung(a.wenn || q.wenn ? { ...a.wenn, ...(q.wenn as T | undefined) } : null), abschnitt: a.name,
  })));
  const werte = Object.entries(m.werte as Record<string, T>).map(([name, w]) => ({ name, wert: new Dez(text(w.wert)), einheit: text(w.einheit), text: text(w.text) }));
  const formeln = (x: unknown) => Object.entries(x as Record<string, string>).map(([name, s]) => ({ name, formel: leseFormel(text(s)) }));
  const groessen = formeln(m.groessen), anschluss = formeln(m.anschluss);
  const leistungen = (l.leistungen as T[]).map((x): Leistung => ({
    id: text(x.id), titel: text(x.titel), text: text(x.text), einheit: text(x.einheit), fuer: x.fuer === 'alle' ? [...VERFAHREN] : x.fuer === undefined ? ['Offene Bauweise'] : liste(x.fuer) as Verfahren[], je: text(x.je) as Leistung['je'], mitAnschluss: x.mit_anschluss === true, einmal: x.einmal === true, teile: liste(x.teile) as Teil[],
    menge: leseFormel(text(x.menge)), nur: x.nur ? leseFormel(text(x.nur)) : null, wenn: bedingung(x.wenn), merkmale: (x.merkmale ?? {}) as Record<string, string>,
    suche: liste(x.suche).map((s) => suchwort(s, text(x.id))), nicht: liste(x.nicht).map((s) => suchwort(s, text(x.id))), grund: text(x.grund),
  }));

  // Querverweise prüfen, damit ein Tippfehler in den Dateien nicht unbemerkt eine Leistung unterdrückt.
  const ids = new Map(fragen.map((q) => [q.id, q]));
  if (ids.size !== fragen.length) throw new RegelFehler('fragen.yaml: Eine Kennung kommt doppelt vor.');
  const pruefeWenn = (b: Bedingung | null, wo: string) => {
    for (const [k, v] of Object.entries(b ?? {})) {
      if (k === 'grundwasser_im_graben') continue;
      const q = ANGABEN[k] ? { optionen: ANGABEN[k] } : ids.get(k);
      if (!q) throw new RegelFehler(`${wo}: Die Frage „${k}“ gibt es nicht.`);
      const falsch = v.find((o) => o !== 'vorhanden' && !q.optionen.includes(o));
      if (falsch) throw new RegelFehler(`${wo}: „${falsch}“ ist keine Antwort auf die Frage „${k}“.`);
    }
  };
  const projekt = new Set([...werte.map((w) => w.name), ...ABGELEITET, ...fragen.filter((q) => q.typ === 'zahl').map((q) => q.id)]);
  const pruefeNamen = (x: Formel, bekannt: Set<string>, wo: string) => { const u = namen(x).find((n) => !bekannt.has(n)); if (u) throw new RegelFehler(`${wo}: Der Wert „${u}“ ist nicht bekannt.`); };
  const jeHaltung = new Set([...projekt, ...HALTUNG]);
  for (const g of groessen) { pruefeNamen(g.formel, jeHaltung, `mengen.yaml, ${g.name}`); jeHaltung.add(g.name); }
  for (const g of anschluss) pruefeNamen(g.formel, projekt, `mengen.yaml, ${g.name}`);
  fragen.forEach((q) => pruefeWenn(q.wenn, `fragen.yaml, ${q.id}`));
  for (const x of leistungen) {
    if (!x.fuer.length || x.fuer.some((v) => !VERFAHREN.includes(v))) throw new RegelFehler(`leistungen.yaml, ${x.id}: „fuer“ ist ungültig.`);
    if (!BEREICHE_JE.includes(x.je)) throw new RegelFehler(`leistungen.yaml, ${x.id}: „je“ ist ungültig.`);
    pruefeWenn(x.wenn, `leistungen.yaml, ${x.id}`);
    for (const y of [x.menge, x.nur]) if (y) pruefeNamen(y, x.je === 'haltung' || x.je === 'anschluss' ? jeHaltung : projekt, `leistungen.yaml, ${x.id}`);
    if (x.suche.length === 0) throw new RegelFehler(`leistungen.yaml, ${x.id}: „suche“ fehlt.`);
  }
  return { status: text(m.status), fragen, werte, tiefenstufen: (m.tiefenstufen as unknown[]).map((x) => new Dez(text(x))), groessen, anschluss, leistungen };
}
