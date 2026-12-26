import { Dez, menge as zeige } from '../zahl.ts';

/** Kleiner Formelrechner für die Regeldateien. Kein eval: nur Zahlen, Namen, + - * / ^, Vergleiche, Klammern, feste Funktionen. */
type Knoten = { a: 'zahl'; w: Dez } | { a: 'name'; n: string } | { a: 'op'; o: string; l: Knoten; r: Knoten } | { a: 'minus'; x: Knoten } | { a: 'fn'; n: string; x: Knoten[] };
export interface Formel { text: string; baum: Knoten }
export type Werte = Record<string, Dez | null | undefined>;
export class FormelFehler extends Error {}

const FUNKTIONEN: Record<string, [number, (x: Dez[]) => Dez]> = {
  max: [2, (x) => Dez.max(...x)], min: [2, (x) => Dez.min(...x)], aufrunden: [1, (x) => x[0]!.ceil()],
};
const PI = new Dez('3.14159265358979');
const STUFE: Record<string, number> = { '>': 1, '<': 1, '+': 2, '-': 2, '*': 3, '/': 3, '^': 4 };

export function leseFormel(text: string): Formel {
  const t = [...text.matchAll(/\s*(?:(\d+(?:\.\d+)?)|([\p{L}_][\p{L}\d_]*)|(.))/gu)].filter((m) => m[0].trim());
  let i = 0;
  const fehler = (s: string): never => { throw new FormelFehler(`Formel „${text}“: ${s}`); };
  const zeichen = () => t[i]?.[3];
  const einzeln = (): Knoten => {
    const m = t[i++];
    if (!m) return fehler('Das Ende fehlt.');
    if (m[1]) return { a: 'zahl', w: new Dez(m[1]) };
    if (m[3] === '-') return { a: 'minus', x: einzeln() };
    if (m[3] === '(') { const x = ausdruck(1); if (zeichen() !== ')') fehler('Eine schließende Klammer fehlt.'); i++; return x; }
    if (!m[2]) return fehler(`„${m[3]}“ ist hier nicht erlaubt.`);
    if (zeichen() !== '(') return { a: 'name', n: m[2] };
    const f = FUNKTIONEN[m[2]] ?? fehler(`Die Funktion „${m[2]}“ gibt es nicht.`);
    i++;
    const x = [ausdruck(1)];
    while (zeichen() === ',') { i++; x.push(ausdruck(1)); }
    if (zeichen() !== ')') fehler('Eine schließende Klammer fehlt.');
    i++;
    if (x.length !== f[0]) fehler(`„${m[2]}“ braucht ${f[0]} Angabe(n).`);
    return { a: 'fn', n: m[2], x };
  };
  const ausdruck = (ab: number): Knoten => {
    let l = einzeln();
    for (let o = zeichen(); o && STUFE[o] && STUFE[o]! >= ab; o = zeichen()) { i++; l = { a: 'op', o, l, r: ausdruck(STUFE[o]! + 1) }; }
    return l;
  };
  const baum = ausdruck(1);
  if (i < t.length) fehler(`„${t[i]![0].trim()}“ ist hier nicht erlaubt.`);
  return { text, baum };
}

export function namen(f: Formel): string[] {
  const n = new Set<string>();
  const geh = (k: Knoten): void => { if (k.a === 'name') { if (k.n !== 'pi') n.add(k.n); } else if (k.a === 'op') { geh(k.l); geh(k.r); } else if (k.a === 'minus') geh(k.x); else if (k.a === 'fn') k.x.forEach(geh); };
  geh(f.baum);
  return [...n];
}

/** Fehlt ein Wert, ist das Ergebnis null. Es wird nie mit einer stillen Null gerechnet. */
export function rechne(f: Formel, w: Werte): Dez | null {
  const r = (k: Knoten): Dez | null => {
    if (k.a === 'zahl') return k.w;
    if (k.a === 'name') return k.n === 'pi' ? PI : w[k.n] ?? null;
    if (k.a === 'minus') return r(k.x)?.neg() ?? null;
    if (k.a === 'fn') { const x = k.x.map(r); return x.some((y) => y === null) ? null : FUNKTIONEN[k.n]![1](x as Dez[]); }
    const a = r(k.l), b = r(k.r);
    // Null mal unbekannt bleibt unbekannt.
    if (a === null || b === null) return null;
    switch (k.o) {
      case '+': return a.plus(b);
      case '-': return a.minus(b);
      case '*': return a.times(b);
      case '/': return b.isZero() ? null : a.div(b);
      case '^': return a.pow(b);
      case '>': return new Dez(a.gt(b) ? 1 : 0);
      default: return new Dez(a.lt(b) ? 1 : 0);
    }
  };
  return r(f.baum);
}

/** Formel mit eingesetzten Zahlen, z. B. „35,00 × 1,10 × (2,45 − 0,60)“. */
export function mitWerten(f: Formel, w: Werte): string {
  const s = (k: Knoten, ab: number): string => {
    if (k.a === 'zahl') return k.w.toString().replace('.', ',');
    if (k.a === 'name') return k.n === 'pi' ? 'π' : w[k.n] ? zeige(w[k.n]!.toDecimalPlaces(3)) : '?';
    if (k.a === 'minus') return `−${s(k.x, 4)}`;
    if (k.a === 'fn') return `${k.n}(${k.x.map((x) => s(x, 1)).join('; ')})`;
    const p = STUFE[k.o]!, t = `${s(k.l, p)} ${{ '*': '×', '/': '÷', '-': '−' }[k.o] ?? k.o} ${s(k.r, p + 1)}`;
    return p < ab ? `(${t})` : t;
  };
  return s(f.baum, 1);
}
