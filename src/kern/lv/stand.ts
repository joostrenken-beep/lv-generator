import { Dez, rundeGeld } from '../zahl.ts';
import type { Ausgabeangaben } from '../ausgabe/modell.ts';
import type { Antworten } from './fragen.ts';

export type Kanalart = 'Schmutzwasser' | 'Regenwasser' | '';
/** Zahlen als kanonischer Text (Punkt als Dezimalzeichen), leer = noch unbekannt. */
/** Reihenfolge wie in der Auswahl. Ohne Angabe gilt offene Bauweise. */
export const VERFAHREN = ['Offene Bauweise', 'Schlauchliner', 'Reparatur'] as const;
export type Verfahren = typeof VERFAHREN[number];
export const PROFILE = ['Kreisprofil', 'Eiprofil', 'Maulprofil', 'Sonderprofil'] as const;
/** Angaben nur für Haltungen, die saniert werden. Fehlen bei offener Bauweise und in älteren Ständen. */
export interface Sanierungsangaben { verfahren?: Verfahren; profil?: string; schaden?: string; kurzliner?: string; manschetten?: string; roboter?: string; /** stillgelegte unter den Anschlüssen */ stillgelegt?: string }
export const verfahrenVon = (h: Sanierungsangaben): Verfahren => h.verfahren ?? 'Offene Bauweise';
export const verfahrenIn = (hs: Sanierungsangaben[]): Verfahren[] => { const v = VERFAHREN.filter((x) => hs.some((h) => verfahrenVon(h) === x)); return v.length ? v : ['Offene Bauweise']; };
export interface Haltung extends Sanierungsangaben { id: string; kanal: Kanalart; von: string; bis: string; laenge: string; dn: string; werkstoff: string; tiefeAnfang: string; tiefeEnde: string; anschluesse: string }
export const HALTUNG_LEER: Omit<Haltung, 'id'> = { kanal: '', von: '', bis: '', laenge: '', dn: '', werkstoff: '', tiefeAnfang: '', tiefeEnde: '', anschluesse: '' };

export interface Punkt { x: number; y: number }
/** Alle Punkte in Bildpunkten der Seite bei 100 %, Ursprung oben links. */
export interface Plan {
  seite: number;
  massstab: { a: Punkt; b: Punkt; meter: string } | null;
  schaechte: (Punkt & { name: string })[];
  strecken: { von: string; bis: string }[];
  /** strecke = Index der Haltung, zu der der Anschluss gehört */
  anschluesse: (Punkt & { strecke: number })[];
}
export const PLAN_LEER: Plan = { seite: 1, massstab: null, schaechte: [], strecken: [], anschluesse: [] };

export interface Herkunft { id: number; lv: string; projekt: string; oz: string; preisstand: string; ep: string | null }
export interface Alternative { id: number; name: string; lv: string; oz: string; preisstand: string; ep: string | null; hinweis: string }
/** Felder, die der Nutzer selbst geändert hat. Sie überstehen eine Neuberechnung. */
export type HandFeld = 'text' | 'menge' | 'ep' | 'quelle';
export interface LvPosition {
  /** Schlüssel aus Los, Leistung und Merkmalen oder „hand-…“ für selbst ergänzte Positionen */
  id: string; leistung: string | null;
  kurztext: string; langtext: string; menge: string | null; einheit: string; ep: string | null;
  /** neu = Text stammt nicht aus einem Quell-LV und muss geprüft werden */
  neu: boolean; textGeprueft: boolean;
  hand: HandFeld[]; herkunft: Herkunft | null; alternativen: Alternative[]; grund: string; preisgrund: string; hinweise: string[];
  /** Preis stammt nicht aus Marktpreisen der Quell-LVs, sondern ist angenommen und zu prüfen */
  preisAnnahme?: boolean;
  /** Text wurde über die Copilot-Brücke formuliert. Bleibt intern markiert, auch nach der Bestätigung. */
  kiText?: boolean;
}
export interface LvTitel { id: string; los: string; name: string; positionen: LvPosition[] }
export interface OffenerPunkt { art: 'unbekannt' | 'annahme' | 'hinweis'; text: string }
export interface LvEntwurf {
  titel: LvTitel[]; offen: OffenerPunkt[];
  /** Vom Nutzer gelöschte Positionen, damit eine Neuberechnung sie nicht zurückbringt */
  geloescht: string[];
  /** Eingangswerte dieser Berechnung, damit der Rechenweg zum Ergebnis passt */
  grundlage: { antworten: Antworten; haltungen: Haltung[]; werte: Record<string, string>; tiefenstufen: string[]; preisannahmen?: Record<string, string>; /** true = nur Vorgaben, sonst die eigenen Vorlagen; fehlt bei LVs aus der Zeit vor den automatischen Langtexten */ langtexte?: true | Record<string, string> };
}
export interface Stand { antworten: Antworten; haltungen: Haltung[]; plan: Plan; lv: LvEntwurf | null; ausgabe?: Ausgabeangaben; /** im Prüfbericht als gesehen bestätigte Hinweise */ gesehen?: string[] }
export const STAND_LEER: Stand = { antworten: {}, haltungen: [], plan: PLAN_LEER, lv: null };

/** Ordnungszahlen ergeben sich aus der Reihenfolge. */
export function nummeriere(titel: LvTitel[]): { los: string; oz: string; titel: LvTitel; positionen: { oz: string; p: LvPosition }[] }[] {
  const zwei = (n: number) => String(n).padStart(2, '0');
  const lose = [...new Set(titel.map((t) => t.los))], mitLos = lose.some((l) => l !== '');
  return lose.flatMap((los, l) => titel.filter((t) => t.los === los).map((t, i) => {
    const oz = `${mitLos ? `${zwei(l + 1)}.` : ''}${zwei(i + 1)}`;
    return { los, oz, titel: t, positionen: t.positionen.map((p, j) => ({ oz: `${oz}.${String((j + 1) * 10).padStart(4, '0')}`, p })) };
  }));
}

export interface Summe { summe: string; ohnePreis: number; ohneMenge: number; neueTexte: number; /** Positionen mit angenommenem Preis und ihr Anteil an der Summe */ angenommen: number; summeAngenommen: string }
/** Kostenschätzung netto. Positionen ohne Menge oder Preis zählen nicht mit und werden gezählt gemeldet. */
export function schaetze(titel: LvTitel[]): Summe {
  let summe = new Dez(0), summeAngenommen = new Dez(0), angenommen = 0, ohnePreis = 0, ohneMenge = 0, neueTexte = 0;
  for (const p of titel.flatMap((t) => t.positionen)) {
    if (p.menge === null) ohneMenge++;
    if (p.ep === null) ohnePreis++;
    if (p.neu && !p.textGeprueft) neueTexte++;
    if (p.ep !== null && p.preisAnnahme) angenommen++;
    if (p.menge === null || p.ep === null) continue;
    const gp = rundeGeld(new Dez(p.menge).times(p.ep));
    summe = summe.plus(gp);
    if (p.preisAnnahme) summeAngenommen = summeAngenommen.plus(gp);
  }
  return { summe: summe.toFixed(2), ohnePreis, ohneMenge, neueTexte, angenommen, summeAngenommen: summeAngenommen.toFixed(2) };
}
