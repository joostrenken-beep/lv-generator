import { HARTE, type Merkmale } from './einordnung.ts';

export interface Kandidat { id: number; name: string; bereich: string; einheit: string; merkmale: Merkmale }
export interface Vorschlag { ids: number[]; aehnlichkeit: number }

const FUELL = new Set(['und', 'der', 'die', 'das', 'mit', 'aus', 'für', 'von', 'in', 'im', 'bis', 'zu', 'den', 'dem', 'inkl', 'einschl', 'einschließlich', 'gemäß', 'nach']);
export const worte = (s: string): string[] => (s.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => w.length > 1 && !FUELL.has(w));
const dreier = (s: string): Set<string> => { const t = ` ${[...worte(s)].sort().join(' ')} `, m = new Set<string>(); for (let i = 0; i < t.length - 2; i++) m.add(t.slice(i, i + 3)); return m; };
const dice = (a: Set<string>, b: Set<string>): number => {
  if (a.size + b.size === 0) return 0;
  let n = 0;
  for (const x of a.size < b.size ? a : b) if ((a.size < b.size ? b : a).has(x)) n++;
  return (2 * n) / (a.size + b.size);
};
/** Textähnlichkeit von 0 bis 1, unabhängig von der Wortreihenfolge. */
export const aehnlichkeit = (a: string, b: string): number => dice(dreier(a), dreier(b));

/** Zahlen im Namen außer Nennweite und Tiefe, z. B. „Dicke bis 15 cm“. Unterscheiden sie sich, ist es eine andere Leistung. */
const zahlen = (k: Kandidat): string => {
  let t = k.name;
  if (k.merkmale.Nennweite) t = t.replace(/(?:DN|NW)(?:\s?\/\s?(?:OD|ID))?\s?\d+(?:\s?\/\s?\d+)?/giu, '');
  if (k.merkmale.Tiefenstufe) for (const z of k.merkmale.Tiefenstufe.match(/\d+,\d+/g) ?? []) t = t.replaceAll(z, '').replaceAll(String(Number(z.replace(',', '.'))).replace('.', ','), '');
  return (t.match(/\d+(?:[,.]\d+)?/g) ?? []).map((z) => String(Number(z.replace(',', '.')))).sort().join('|');
};

/** Gründe, die gegen eine Zusammenfassung sprechen. Leer = zulässig. */
export function unterschiede(a: Kandidat, b: Kandidat): string[] {
  const u: string[] = [];
  if (a.einheit !== b.einheit) u.push(`Einheit ${a.einheit || 'fehlt'} / ${b.einheit || 'fehlt'}`);
  for (const k of new Set([...Object.keys(a.merkmale), ...Object.keys(b.merkmale)])) {
    const x = a.merkmale[k], y = b.merkmale[k];
    if (x === y) continue;
    if ((HARTE as readonly string[]).includes(k) || (x && y)) u.push(`${k} ${x ?? 'ohne Angabe'} / ${y ?? 'ohne Angabe'}`);
  }
  if (a.bereich && b.bereich && a.bereich !== b.bereich) u.push(`Leistungsbereich ${a.bereich} / ${b.bereich}`);
  if (zahlen(a) !== zahlen(b)) u.push('andere Zahlenangaben im Text');
  return u;
}

/** Bildet Vorschläge. Jede Position muss zu allen anderen der Gruppe passen. */
export function schlageVor(liste: Kandidat[], schwelle: number, abgelehnt: (a: number, b: number) => boolean): Vorschlag[] {
  const bloecke = new Map<string, Kandidat[]>();
  for (const k of liste) {
    if (!k.einheit || !k.name) continue;
    const s = [k.einheit, k.bereich, ...HARTE.map((h) => k.merkmale[h] ?? ''), zahlen(k)].join('\u0001');
    const b = bloecke.get(s);
    if (b) b.push(k); else bloecke.set(s, [k]);
  }
  const aus: Vorschlag[] = [];
  for (const block of bloecke.values()) {
    const offen = block.map((k) => ({ k, d: dreier(k.name) }));
    while (offen.length > 1) {
      const kern = offen.shift()!;
      const gruppe = [kern];
      let min = 1;
      for (let i = 0; i < offen.length;) {
        const x = offen[i]!;
        const w = Math.min(...gruppe.map((g) => dice(g.d, x.d)));
        if (w >= schwelle && gruppe.every((g) => !abgelehnt(g.k.id, x.k.id) && unterschiede(g.k, x.k).length === 0)) { gruppe.push(x); min = Math.min(min, w); offen.splice(i, 1); } else i++;
      }
      if (gruppe.length > 1) aus.push({ ids: gruppe.map((g) => g.k.id), aehnlichkeit: min });
    }
  }
  return aus.sort((a, b) => b.ids.length - a.ids.length || b.aehnlichkeit - a.aehnlichkeit);
}
