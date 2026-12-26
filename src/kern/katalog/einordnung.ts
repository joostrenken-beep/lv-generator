import type { Positionsart } from '../typen.ts';
import { einheitSchluessel, type Regeln, type Suchwort } from './regeln.ts';

export type Merkmale = Record<string, string>;
export interface Einordnung { name: string; bereich: string; einheit: string; merkmale: Merkmale }
export interface Eingang { kurztext: string; langtext: string; einheit: string; art: Positionsart; /** Titel von außen nach innen */ pfad: string[] }

/** Diese Merkmale verhindern eine Zusammenfassung auch dann, wenn nur eine Seite sie nennt. */
export const HARTE = ['Nennweite', 'Tiefenstufe'] as const;
export const ZAHLENMERKMALE = ['Nennweite', 'Tiefenstufe', 'Wanddicke'];

const eindeutig = (x: string[]) => [...new Set(x)].join(' + ');
const treffer = (w: Suchwort[], t: string) => w.filter((x) => x.muster.test(t));

function nennweiten(t: string): string {
  return eindeutig([...t.matchAll(/(?<![\p{L}])(?:DN|NW)(?:\s?\/\s?(?:OD|ID))?\s?(\d{2,4}(?:\s?\/\s?\d{2,4})?)(?!\d)/giu)].map((m) => `DN ${m[1]!.replace(/\s/g, '')}`));
}

const Z = '(\\d{1,2}(?:[,.]\\d{1,2})?)';
const meter = (s: string) => Number(s.replace(',', '.')).toFixed(2).replace('.', ',');
/** Nur Angaben, bei denen „Tiefe“ in unmittelbarer Nähe steht. */
export function tiefenstufe(t: string): string {
  const nah = '[^.;\\d\\n]{0,20}';
  const spanne = `(?:über\\s*)?${Z}\\s*(?:m\\s*)?(?:bis|-|–)\\s*${Z}\\s*m(?![m²³\\d])`, bis = `bis\\s*(?:zu\\s*)?${Z}\\s*m(?![m²³\\d])`;
  const wort = '(?:tiefe|tief|\\bt\\s*=)';
  const m = t.match(new RegExp(`${wort}${nah}${spanne}`, 'iu')) ?? t.match(new RegExp(`${spanne}\\s*(?:tiefe|tief)`, 'iu'));
  if (m) return `über ${meter(m[1]!)} bis ${meter(m[2]!)} m`;
  const b = t.match(new RegExp(`${wort}${nah}${bis}`, 'iu')) ?? t.match(new RegExp(`${bis}\\s*(?:tiefe|tief)`, 'iu'));
  return b ? `bis ${meter(b[1]!)} m` : '';
}

const wanddicke = (t: string): string => {
  const m = t.match(/(?:wanddicke|wandstärke)[^;\d\n]{0,20}(\d{1,3}(?:[,.]\d{1,2})?)\s*mm/iu);
  return m ? `${m[1]!.replace('.', ',')} mm` : '';
};

const boden = (t: string): string => {
  const k = t.match(/(?:bodenklassen?|\bBK|\bBKL)\.?\s*(\d(?:\s*(?:-|–|bis|und|,)\s*\d)*)/iu);
  if (k) return `Bodenklasse ${k[1]!.replace(/\s*(-|–|bis)\s*/g, '-').replace(/\s+/g, ' ')}`;
  const h = t.match(/homogenbereich(?:e)?\s+([A-Z]{1,3}\s?\d*|\d+)(?![\p{L}])/iu);
  return h ? `Homogenbereich ${h[1]!.toUpperCase().replace(/\s/g, '')}` : '';
};

/** Unterpositionen heißen oft nur „DN 200“. Dann gehört die Sammelgruppe zum Namen. */
export function vollname(kurztext: string, pfad: string[]): string {
  const worte = kurztext.match(/\p{L}{4,}/gu) ?? [];
  return worte.length === 0 && pfad.length ? `${pfad.at(-1)}: ${kurztext || 'ohne Kurztext'}` : kurztext;
}

export function ordneEin(p: Eingang, r: Regeln): Einordnung {
  const name = vollname(p.kurztext, p.pfad);
  // Von der genauesten zur allgemeinsten Angabe; die erste Fundstelle gilt.
  const quellen = [name, p.langtext];
  const suche = (f: (t: string) => string): string => { for (const q of quellen) { const w = f(q); if (w) return w; } return ''; };

  const merkmale: Merkmale = {};
  const setze = (k: string, w: string) => { if (w) merkmale[k] = w; };
  setze('Nennweite', suche(nennweiten));
  // „bis 3,50 m“ im Kurztext und „über 1,75 bis 3,50 m“ im Langtext: die genauere Angabe mit gleicher Obergrenze nehmen.
  const [kurz, lang] = [tiefenstufe(name), tiefenstufe(p.langtext)];
  setze('Tiefenstufe', kurz.startsWith('bis') && lang.startsWith('über') && lang.endsWith(kurz) ? lang : kurz || lang);
  for (const m of r.merkmale) {
    const w = suche((t) => (m.name === 'Bodenangabe' ? boden(t) : '') || eindeutig(m.werte.filter((x) => treffer(x.worte, t).length > 0).map((x) => x.name)));
    setze(m.name, w);
  }
  setze('Wanddicke', suche(wanddicke));

  let bereich = '';
  if (p.art === 'stundenlohn') bereich = 'Stundenlohnarbeiten';
  else {
    const titel = p.pfad.join('\n');
    const punkte = r.bereiche.map((b) => {
      const k = treffer(b.worte, name);
      // Kurztext zählt am meisten, dabei das längste Wort; dann Titel, dann Langtext.
      return { name: b.name, n: (k.length ? 4 + Math.max(...k.map((x) => x.laenge)) / 100 : 0) + (treffer(b.worte, titel).length ? 2 : 0) + (treffer(b.worte, p.langtext).length ? 1 : 0) };
    }).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    // Gleichstand: nicht raten.
    if (punkte[0] && punkte[0].n !== punkte[1]?.n) bereich = punkte[0].name;
  }
  return { name, bereich, einheit: r.einheiten.get(einheitSchluessel(p.einheit)) ?? p.einheit.trim(), merkmale };
}
