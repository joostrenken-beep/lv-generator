import { betrag, namensmuster } from '../ausgabe/fundstellen.ts';

export type Platzhalterart = 'BIETER' | 'PROJEKT' | 'ORT' | 'STRASSE' | 'AUFTRAGGEBER' | 'PERSON' | 'KONTAKT' | 'BETRAG' | 'NUMMER' | 'BEGRIFF';
export interface Bekannt { art: Platzhalterart; wert: string }
export interface Ersetzung { platzhalter: string; wert: string }

/** Muster für Angaben, die nicht in den Daten stehen. Reihenfolge = Vorrang. Eigennamen ohne Anrede erkennt kein Muster. */
const MUSTER: [Platzhalterart, () => RegExp][] = [
  ['KONTAKT', () => /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)\S+|(?:(?:Tel|Telefon|Fax|Mobil)\.?\s*:?\s*)[+\d][\d\s/()-]{5,}\d|(?<!\d)(?:\+49\s?(?:\(0\)\s?)?|\(?0)\d{2,5}\)?\s?[\s/-]\s?\d[\d\s-]{2,}\d/giu],
  ['BETRAG', () => betrag('giu')],
  ['PERSON', () => /(?<!\p{L})(?:Herrn?|Frau|Dipl\.-Ing\.|Dr\.(?:-Ing\.)?|Prof\.)(?:\s+(?:Dr\.|Dipl\.-Ing\.|Ing\.))*(?:\s+\p{Lu}[\p{L}-]+){1,2}/gu],
  ['ORT', () => /(?<!\d)\d{5}\s+\p{Lu}[\p{L}-]+(?:\s(?:am|an der|im|bei)\s\p{Lu}[\p{L}-]+)?/gu],
  ['STRASSE', () => /(?<!\p{L})\p{Lu}[\p{L}-]*(?:straße|strasse|gasse|allee|str\.|-Straße|\sStr\.)(?:\s+\d+\s?[a-z]?(?!\p{L}|\d))?|(?<!\p{L})\p{Lu}[\p{L}-]*(?:weg|platz|ring|damm|ufer|markt)\s+\d+(?!\d)/gu],
];
const PLATZ = /(\[(?:BIETER|PROJEKT|ORT|STRASSE|AUFTRAGGEBER|PERSON|KONTAKT|BETRAG|NUMMER|BEGRIFF)_\d+\])/;
/** Auch gebeugte Formen treffen, zum Beispiel „Musterstadts“. */
const gebeugt = (name: string) => namensmuster(name).replace(/\(\?!\[\\p\{L\}\\p\{N\}\]\)$/, '(?:e?s|er|n)?(?![\\p{L}\\p{N}])');

/** Ersetzt Namen, Orte, Beträge und Kontaktdaten durch Platzhalter. Gleicher Wert, gleicher Platzhalter. */
export class Tarnung {
  readonly ersetzt: Ersetzung[] = [];
  /** Platzhalter, die schon im Text standen, nicht doppelt vergeben */
  private readonly belegt = new Set<string>();
  private readonly nach = new Map<string, string>();
  private readonly zaehler = new Map<Platzhalterart, number>();
  private readonly bekannt: Map<string, Platzhalterart>;
  private readonly muster: RegExp | null;

  constructor(bekannte: Bekannt[], private readonly keineStrassen: string[]) {
    const schluessel = (w: string) => w.trim().replace(/\s+/g, ' ').toLowerCase();
    this.bekannt = new Map();
    for (const b of bekannte) if (b.wert.trim().length >= 3 && !this.bekannt.has(schluessel(b.wert))) this.bekannt.set(schluessel(b.wert), b.art);
    // Längste zuerst, damit „Musterstadt Nord“ nicht als „[ORT_1] Nord“ stehen bleibt.
    const w = [...this.bekannt.keys()].sort((a, b) => b.length - a.length);
    this.muster = w.length ? new RegExp(w.map(gebeugt).join('|'), 'giu') : null;
  }

  private artVon(m: string): Platzhalterart {
    const w = m.replace(/\s+/g, ' ').toLowerCase();
    for (const x of [w, w.slice(0, -1), w.slice(0, -2)]) { const a = this.bekannt.get(x); if (a) return a; }
    return 'BEGRIFF';
  }
  private platzhalter(art: Platzhalterart, wert: string): string {
    const w = wert.replace(/\s+/g, ' ').trim(), k = w.toLowerCase(), da = this.nach.get(k);
    if (da) return da;
    let n = (this.zaehler.get(art) ?? 0) + 1;
    while (this.belegt.has(`[${art}_${n}]`)) n++;
    const p = `[${art}_${n}]`;
    this.zaehler.set(art, n); this.nach.set(k, p); this.ersetzt.push({ platzhalter: p, wert: w });
    return p;
  }
  /** Nur außerhalb schon gesetzter Klammern ersetzen. */
  private aussen(t: string, f: (x: string) => string): string { return t.split(PLATZ).map((x, i) => (i % 2 ? x : f(x))).join(''); }

  tarne(text: string): string {
    let t = text;
    text.split(PLATZ).forEach((x, i) => { if (i % 2) this.belegt.add(x); });
    if (this.muster) t = this.aussen(t, (x) => x.replace(this.muster!, (m) => this.platzhalter(this.artVon(m), m)));
    const aus = new Set(this.keineStrassen.map((x) => x.toLowerCase()));
    for (const [art, m] of MUSTER) t = this.aussen(t, (x) => x.replace(m(), (y) => (art === 'STRASSE' && aus.has(y.toLowerCase()) ? y : this.platzhalter(art, y))));
    return t;
  }
}

/** Setzt die Werte wieder ein. Unbekannte Platzhalter bleiben stehen und sperren später die Ausgabe. */
export const enttarne = (t: string, ersetzt: Ersetzung[]): string => { const m = new Map(ersetzt.map((e) => [e.platzhalter, e.wert])); return t.replace(new RegExp(PLATZ, 'g'), (p) => m.get(p) ?? p); };
