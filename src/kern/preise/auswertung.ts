import type { Regeln } from '../katalog/regeln.ts';
import { Dez, rundeGeld } from '../zahl.ts';
import type { Hochrechnung } from './index.ts';

export type Medianart = 'projekt' | 'alle';
export interface Preis {
  positionId: number; projekt: string; lvId: number;
  preisart: 'angebot' | 'auftrag' | 'schaetzung';
  /** JJJJ-MM oder leer */
  preisstand: string; ep: Dez; menge: Dez | null; hochrechnung: Hochrechnung | null;
}
export interface Einzelwert { preis: Preis; /** auf den Zielstand gerechnet, ohne Index der Originalpreis */ wert: Dez; zaehlt: boolean; ausreisser: boolean }
export interface Auswertung {
  einzelwerte: Einzelwert[];
  anzahlPreise: number; anzahlWerte: number;
  min: Dez | null; median: Dez | null; max: Dez | null; juengster: Preis | null;
  warnungen: string[];
}

export function median(w: Dez[]): Dez | null {
  if (!w.length) return null;
  const s = [...w].sort((a, b) => a.cmp(b)), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : s[m - 1]!.plus(s[m]!).div(2);
}

const nach = <T, K>(liste: T[], f: (x: T) => K): T[][] => {
  const m = new Map<K, T[]>();
  for (const x of liste) { const k = f(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return [...m.values()];
};

/**
 * Median mit einem Wert je Projekt: Auftragspreis, sonst Median der Angebote. Eigene Schätzungen zählen nie mit.
 * Kommt die Leistung in einem LV mehrfach vor, zählt zuerst der Median innerhalb des LV.
 */
export function werteAus(preise: Preis[], regeln: Regeln['auswertung'], art: Medianart = 'projekt', zielmenge: Dez | null = null): Auswertung {
  const werte = preise.map((preis) => ({ preis, wert: preis.hochrechnung ? preis.ep.times(preis.hochrechnung.faktor) : preis.ep }));
  const markt = werte.filter((w) => w.preis.preisart !== 'schaetzung');
  const benutzt = art === 'alle' ? markt : nach(markt, (w) => w.preis.projekt).flatMap((p) => { const a = p.filter((w) => w.preis.preisart === 'auftrag'); return a.length ? a : p; });
  const reihe = art === 'alle' ? benutzt.map((w) => w.wert)
    : nach(benutzt, (w) => w.preis.projekt).map((p) => median(nach(p, (w) => w.preis.lvId).map((l) => median(l.map((w) => w.wert))!))!);
  const m = median(reihe);
  const ausreisser = (w: Dez) => m !== null && reihe.length >= regeln.mindestwerte && m.gt(0) && (w.gt(m.times(regeln.ausreisserFaktor)) || w.lt(m.div(regeln.ausreisserFaktor)));
  const einzelwerte = werte.map((w) => ({ ...w, zaehlt: benutzt.includes(w), ausreisser: benutzt.includes(w) && ausreisser(w.wert) }));
  const sortiert = benutzt.map((w) => w.wert).sort((a, b) => a.cmp(b));
  const juengster = benutzt.map((w) => w.preis).filter((p) => p.preisstand).sort((a, b) => b.preisstand.localeCompare(a.preisstand))[0] ?? null;

  const warnungen: string[] = [];
  if (m !== null && reihe.length < regeln.mindestwerte) warnungen.push(`Der Median beruht auf nur ${reihe.length} ${reihe.length === 1 ? 'Wert' : 'Werten'} (empfohlen: mindestens ${regeln.mindestwerte}).`);
  const aus = einzelwerte.filter((w) => w.ausreisser).length;
  if (aus) warnungen.push(`${aus} ${aus === 1 ? 'Preis weicht' : 'Preise weichen'} stark vom Median ab.`);
  const ohne = benutzt.filter((w) => !w.preis.hochrechnung).length;
  if (ohne) warnungen.push(ohne === benutzt.length ? 'Ohne passenden Preisindex: Alle Werte sind Originalpreise.' : `${ohne} von ${benutzt.length} Preisen konnten nicht hochgerechnet werden und gehen als Originalpreis ein.`);
  const ersatz = benutzt.find((w) => w.preis.hochrechnung?.ersatz)?.preis.hochrechnung;
  if (ersatz) warnungen.push(`Für den gewünschten Preisstand gibt es noch keinen Indexwert. Verwendet wird der letzte Wert (${ersatz.nach}).`);
  if (benutzt.some((w) => w.wert.lte(0))) warnungen.push('Mindestens ein Preis ist null oder negativ.');
  const mengen = benutzt.map((w) => w.preis.menge).filter((x): x is Dez => !!x && x.gt(0));
  if (zielmenge?.gt(0) && mengen.length) {
    const f = regeln.mengenFaktor;
    if (zielmenge.gt(Dez.max(...mengen).times(f))) warnungen.push('Ihre Menge ist viel größer als in allen Quellen. Der Einheitspreis ist vermutlich zu hoch.');
    else if (zielmenge.lt(Dez.min(...mengen).div(f))) warnungen.push('Ihre Menge ist viel kleiner als in allen Quellen. Der Einheitspreis ist vermutlich zu niedrig.');
  }
  return { einzelwerte, anzahlPreise: benutzt.length, anzahlWerte: reihe.length, min: sortiert[0] ? rundeGeld(sortiert[0]) : null, median: m && rundeGeld(m), max: sortiert.length ? rundeGeld(sortiert.at(-1)!) : null, juengster, warnungen };
}
