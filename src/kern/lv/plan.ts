import { alsText, Dez } from '../zahl.ts';
import { type Haltung, HALTUNG_LEER, type Plan, type Punkt } from './stand.ts';

const abstand = (a: Punkt, b: Punkt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Meter je Bildpunkt oder null, solange der Maßstab fehlt. */
export function meterJePunkt(p: Plan): number | null {
  if (!p.massstab) return null;
  const d = abstand(p.massstab.a, p.massstab.b);
  return d > 0 ? Number(p.massstab.meter) / d : null;
}
/** Auf 0,1 m gerundet, genauer ist Antippen nicht. */
export function streckenlaenge(p: Plan, i: number): string {
  const m = meterJePunkt(p), s = p.strecken[i], a = p.schaechte.find((x) => x.name === s?.von), b = p.schaechte.find((x) => x.name === s?.bis);
  return m === null || !a || !b ? '' : alsText(new Dez(abstand(a, b) * m).toDecimalPlaces(1))!;
}

/** Punkt antippen: vorhandenen Schacht in der Nähe treffen oder neuen anlegen; mit dem vorigen verbinden. */
export function setzeSchacht(p: Plan, q: Punkt, voriger: string | null, naehe: number): { plan: Plan; name: string } {
  const nah = p.schaechte.map((s) => ({ s, d: abstand(s, q) })).filter((x) => x.d <= naehe).sort((a, b) => a.d - b.d)[0]?.s;
  let name = nah?.name;
  const plan = { ...p };
  if (!name) {
    let n = 1;
    while (p.schaechte.some((s) => s.name === `S${n}`)) n++;
    name = `S${n}`;
    plan.schaechte = [...p.schaechte, { ...q, name }];
  }
  if (voriger && voriger !== name && !p.strecken.some((s) => (s.von === voriger && s.bis === name) || (s.von === name && s.bis === voriger))) plan.strecken = [...p.strecken, { von: voriger, bis: name }];
  return { plan, name };
}

/** Ordnet den Anschluss der nächstgelegenen Haltung zu. */
export function setzeAnschluss(p: Plan, q: Punkt): Plan {
  let best = -1, d = Infinity;
  p.strecken.forEach((s, i) => {
    const a = p.schaechte.find((x) => x.name === s.von)!, b = p.schaechte.find((x) => x.name === s.bis)!;
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = l2 ? Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l2)) : 0;
    const e = abstand(q, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    if (e < d) { d = e; best = i; }
  });
  return best < 0 ? p : { ...p, anschluesse: [...p.anschluesse, { ...q, strecke: best }] };
}

/** Überträgt Länge und Anschlüsse. Übrige Angaben schon vorhandener Haltungen bleiben erhalten. */
export function planAlsHaltungen(p: Plan, vorhanden: Haltung[], neueId: () => string): Haltung[] {
  const aus = [...vorhanden];
  p.strecken.forEach((s, i) => {
    const neu = { laenge: streckenlaenge(p, i), anschluesse: String(p.anschluesse.filter((a) => a.strecke === i).length) };
    const j = aus.findIndex((h) => h.von === s.von && h.bis === s.bis);
    if (j < 0) aus.push({ ...HALTUNG_LEER, id: neueId(), von: s.von, bis: s.bis, ...neu }); else aus[j] = { ...aus[j]!, ...neu };
  });
  return aus;
}
