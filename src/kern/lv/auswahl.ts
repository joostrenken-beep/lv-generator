import type { Merkmale } from '../katalog/einordnung.ts';
import { Dez } from '../zahl.ts';
import type { Bedarf } from './berechnung.ts';

export interface Quelle { id: number; name: string; einheit: string; merkmale: Merkmale; preisstand: string; hatPreis: boolean }
export interface Wahl { id: number; punkte: number; passt: string[]; offen: string[]; gegen: string[] }
export interface Auswahl { gewaehlt: Wahl | null; alternativen: Wahl[]; andereEinheiten: string[]; /** gleich lautende Quellpositionen neben der gewählten */ gleiche: number[] }

const zahl = (t: string | undefined) => Number(t?.match(/[\d,]+/)?.[0].replace(',', '.'));
function spanne(t: string): { von: Dez; bis: Dez | null } | null {
  const z = (t.match(/\d+,\d+/g) ?? []).map((x) => new Dez(x.replace(',', '.')));
  if (!z.length) return null;
  if (t.startsWith('über')) return { von: z[0]!, bis: z[1] ?? null };
  return { von: new Dez(0), bis: z[0]! };
}

/**
 * Sucht passende Quellpositionen. Gewählt wird nur, was in Einheit, Nennweite, Werkstoff, Verbauart und Tiefe nicht widerspricht.
 * Widersprechende Positionen erscheinen höchstens als Alternative mit Hinweis.
 */
export function waehle(b: Bedarf, quellen: Quelle[]): Auswahl {
  const l = b.leistung;
  const namentlich = quellen.filter((q) => l.suche.some((s) => s.muster.test(q.name)) && !l.nicht.some((s) => s.muster.test(q.name)));
  const andereEinheiten = [...new Set(namentlich.filter((q) => q.einheit !== l.einheit).map((q) => q.einheit || 'ohne Einheit'))];
  const wahlen = namentlich.filter((q) => q.einheit === l.einheit).map((q): Wahl & { q: Quelle } => {
    const passt: string[] = [], offen: string[] = [], gegen: string[] = [];
    for (const k of ['Nennweite', 'Werkstoff', 'Verbauart', 'Linerart', 'Wanddicke']) {
      const soll = b.merkmale[k], ist = q.merkmale[k];
      // Bei Eiprofil nennt die Quelle oft Breite und Höhe, zum Beispiel DN 600/900.
      const gleich = soll === ist || (!!b.merkmale.Profil && !!ist?.startsWith(`${soll}/`)) || (k === 'Wanddicke' && zahl(soll) === zahl(ist));
      if (soll && ist) (gleich ? passt : gegen).push(gleich ? k : `${k} ${ist} statt ${soll}`);
      else if (soll) offen.push(`${k} in der Quelle nicht genannt`);
      else if (ist && k in b.merkmale) offen.push(`${k} noch unbekannt, Quelle nennt ${ist}`);
    }
    if (l.teile.includes('profil') && (b.merkmale.Profil || 'Kreisprofil') !== (q.merkmale.Profil ?? 'Kreisprofil')) gegen.push(`${q.merkmale.Profil ?? 'Kreisprofil'} statt ${b.merkmale.Profil || 'Kreisprofil'}`);
    const s = q.merkmale.Tiefenstufe ? spanne(q.merkmale.Tiefenstufe) : null;
    if (b.tiefen) {
      if (!s) offen.push('Tiefe in der Quelle nicht genannt');
      else if (b.tiefen.max.gt(s.bis ?? Infinity) || b.tiefen.min.lt(s.von)) gegen.push(`Tiefe ${q.merkmale.Tiefenstufe}`);
      else passt.push('Tiefe');
    } else if (s) offen.push(`Quelle gilt für Tiefe ${q.merkmale.Tiefenstufe}`);
    return { id: q.id, q, passt, offen, gegen, punkte: passt.length * 10 - offen.length * 5 - gegen.length * 100 + (q.hatPreis ? 3 : 0) };
  }).sort((x, y) => y.punkte - x.punkte || y.q.preisstand.localeCompare(x.q.preisstand) || x.id - y.id);
  // Gleich lautende Positionen aus mehreren LVs nur einmal anbieten.
  const text = (q: Quelle) => JSON.stringify([q.name.toLowerCase(), q.merkmale]);
  const gesehen = new Set<string>();
  const verschieden = wahlen.filter((w) => { const s = text(w.q); if (gesehen.has(s)) return false; gesehen.add(s); return true; });
  const gewaehlt = verschieden.find((w) => w.gegen.length === 0) ?? null;
  const ohneQ = ({ q: _, ...w }: Wahl & { q: Quelle }): Wahl => w;
  return { gewaehlt: gewaehlt && ohneQ(gewaehlt), alternativen: verschieden.filter((w) => w !== gewaehlt).slice(0, 3).map(ohneQ), andereEinheiten,
    gleiche: gewaehlt ? wahlen.filter((w) => w !== gewaehlt && text(w.q) === text(gewaehlt.q)).map((w) => w.id) : [] };
}

export function begruende(b: Bedarf, a: Auswahl): string {
  const fuer = `${b.leistung.grund}.`;
  if (!a.gewaehlt) return `${fuer} Keine passende Quellposition gefunden, der Langtext stammt aus einer Vorlage. Text und Preis bitte prüfen.${a.andereEinheiten.length ? ` Ähnliche Positionen gibt es nur mit anderer Einheit (${a.andereEinheiten.join(', ')} statt ${b.leistung.einheit}).` : ''}`;
  return `${fuer} ${a.gewaehlt.passt.length ? `Übereinstimmung bei ${a.gewaehlt.passt.join(', ')}.` : 'Übereinstimmung im Kurztext.'}`;
}
