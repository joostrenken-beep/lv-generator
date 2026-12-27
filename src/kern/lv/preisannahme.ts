import { parseDocument } from 'yaml';
import { RegelFehler } from '../katalog/regeln.ts';
import { Dez } from '../zahl.ts';
import type { Bedarf } from './berechnung.ts';
import type { Leistung } from './regelwerk.ts';

/** Ein einzeln änderbarer Preis. schluessel z. B. „preis:rohr:300“ */
export interface Preisstufe { schluessel: string; leistung: string; nach: 'dn' | 'tiefe' | null; bis: Dez | null; text: string; einheit: string; preis: Dez }

export function lesePreisannahmen(yaml: string, leistungen: Leistung[]): Preisstufe[] {
  const d = parseDocument(yaml), f = d.errors[0];
  if (f) throw new RegelFehler(`preisannahmen.yaml: Schreibfehler in Zeile ${f.linePos?.[0].line ?? '?'}.`);
  const preise = (d.toJS() as { preise: Record<string, number | Record<string, [number | 'mehr', number][]>> }).preise;
  const fremd = Object.keys(preise).find((k) => !leistungen.some((l) => l.id === k));
  if (fremd) throw new RegelFehler(`preisannahmen.yaml: Die Leistung „${fremd}“ gibt es nicht.`);
  return leistungen.flatMap((l): Preisstufe[] => {
    const p = preise[l.id];
    if (p === undefined) return [];
    const basis = { leistung: l.id, einheit: l.einheit };
    const zahl = (x: unknown) => { if (typeof x !== 'number' || !(x > 0)) throw new RegelFehler(`preisannahmen.yaml, ${l.id}: Der Preis muss eine Zahl größer 0 sein.`); return new Dez(x); };
    if (typeof p !== 'object') return [{ ...basis, schluessel: `preis:${l.id}`, nach: null, bis: null, text: l.text, preis: zahl(p) }];
    const nach = 'dn' in p ? 'dn' as const : 'tiefe' as const, stufen = p[nach];
    if (!stufen?.length || stufen.at(-1)![0] !== 'mehr') throw new RegelFehler(`preisannahmen.yaml, ${l.id}: Die letzte Stufe muss „mehr“ heißen.`);
    const name = (g: number) => (nach === 'dn' ? `DN ${g}` : `${g.toFixed(2).replace('.', ',')} m Tiefe`);
    return stufen.map(([g, x], i) => ({
      ...basis, nach, schluessel: `preis:${l.id}:${g}`, bis: g === 'mehr' ? null : new Dez(g), preis: zahl(x),
      text: `${l.text}, ${g === 'mehr' ? `über ${name(stufen[i - 1]![0] as number)}` : `bis ${name(g)}`}`,
    }));
  });
}

/** Angenommener Preis für eine Leistung. Fehlt die Nennweite oder Tiefe, gilt die mittlere Stufe mit Hinweis. */
export function nimmPreisAn(b: Bedarf, stufen: Preisstufe[]): { preis: Dez; stufe: string } | null {
  const s = stufen.filter((x) => x.leistung === b.leistung.id), nach = s[0]?.nach;
  if (!s[0]) return null;
  if (!nach) return { preis: s[0].preis, stufe: '' };
  const profil = b.merkmale.Profil ? ` Der Preis richtet sich nur nach der Breite, nicht nach dem ${b.merkmale.Profil}.` : '';
  const dn = b.merkmale.Nennweite?.match(/\d+/)?.[0];
  const wert = nach === 'dn' ? (dn ? new Dez(dn) : null) : b.tiefen?.max ?? null;
  const t = wert ? s.find((x) => !x.bis || wert.lte(x.bis))! : s[Math.floor((s.length - 1) / 2)]!;
  return { preis: t.preis, stufe: `${wert ? '' : `${nach === 'dn' ? 'Nennweite' : 'Tiefe'} unbekannt, mittlere Preisstufe verwendet.`}${profil}`.trim() };
}
