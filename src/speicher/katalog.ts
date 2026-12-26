import type { SqlValue } from '@sqlite.org/sqlite-wasm';
import regelText from '../../regeln/merkmale.yaml?raw';
import { type Einordnung, type Merkmale, ordneEin, ZAHLENMERKMALE } from '../kern/katalog/einordnung.ts';
import { aehnlichkeit, type Kandidat, schlageVor, unterschiede } from '../kern/katalog/gruppierung.ts';
import { leseRegeln } from '../kern/katalog/regeln.ts';
import { type Medianart, type Preis, werteAus } from '../kern/preise/auswertung.ts';
import { IndexFehler, type Indexreihe, leseIndexCsv, quartalAus, rechneFaktor, reihenname } from '../kern/preise/index.ts';
import type { Gliederung, Meldung, Positionsart } from '../kern/typen.ts';
import { alsText, Dez } from '../kern/zahl.ts';
import { Dienst, type Preisart } from './dienst.ts';
import { Datenfehler } from './fehler.ts';

/** Erhöhen, wenn sich das Programm der Einordnung ändert. Dann werden alle Positionen neu eingeordnet. */
const EINORDNUNG_FASSUNG = 1;
const regeln = leseRegeln(regelText);

export interface Suchfilter { text: string; bereich: string; nennweite: string; einheit: string; ab: number }
export interface Fund {
  id: number; name: string; oz: string; bereich: string; einheit: string; menge: string | null; ep: string | null; art: Positionsart;
  lvId: number; lv: string; preisstand: string; preisart: Preisart; gruppe: number | null;
}
export interface Suchergebnis { anzahl: number; funde: Fund[]; }
export interface Filterwerte { bereiche: { name: string; n: number }[]; nennweiten: string[]; einheiten: string[]; ohneBereich: number }
export interface Hand { bereich?: string; merkmale?: Merkmale }

export interface PreisZeile {
  id: number; lvId: number; lv: string; projekt: string; oz: string; preisart: Preisart; preisstand: string; menge: string | null; ep: string;
  wert: string; faktor: string | null; von: string; nach: string; zaehlt: boolean; ausreisser: boolean;
}
export interface Preisbild {
  zeilen: PreisZeile[]; anzahlPreise: number; anzahlWerte: number; min: string | null; median: string | null; max: string | null;
  juengster: { ep: string; preisstand: string } | null; warnungen: string[]; medianart: Medianart; ziel: string; reihe: string;
}
export interface KatalogDetail {
  position: Fund & { langtext: string; kurztext: string; pfad: string[]; projekt: string; bieter: string; seite: number | null };
  merkmale: Merkmale; hand: Hand;
  gruppe: { id: number; name: string; mitglieder: Fund[] } | null;
  aehnliche: (Fund & { unterschiede: string[]; gleicheEinheit: boolean })[];
  preise: Preisbild | null;
}
export interface GruppenVorschlag { name: string; positionen: Fund[]; aehnlichkeit: number; /** bestehende Gruppe, die ergänzt würde */ gruppe: number | null }
export interface Preiseinstellung { medianart: Medianart; ziel: string; zielFest: boolean; standard: string; zuordnung: Record<string, string>; reihen: { name: string; von: string; bis: string; n: number }[]; bereiche: string[]; regelstatus: string }

const FUND = `p.id, e.name, p.oz, e.bereich, e.einheit, p.menge, p.ep, p.art, l.id AS lvId, l.bezeichnung AS lv, coalesce(l.preisstand, '') AS preisstand, l.preisart, z.katalog_id AS gruppe`;
const AUS = `FROM quell_position p JOIN einordnung e ON e.position_id = p.id JOIN quell_lv l ON l.id = p.lv_id LEFT JOIN katalog_zuordnung z ON z.position_id = p.id`;
const SEITE = 50;

type Kand = Kandidat & { gruppe: number | null };

/** Erweitert den Datendienst um Einordnung, Suche, Zusammenfassung und Preisauswertung. */
export class KatalogDienst extends Dienst {
  private gemerkt = new Map<string, { hand: string; gruppe: number | null }>();
  readonly heute: () => string = () => new Date().toISOString().slice(0, 7);

  override async starte(): Promise<void> {
    await super.starte();
    // Kurze Begriffe wie „15“ oder „t“ nur als ganzes Wort, sonst wäre fast alles ein Treffer.
    let muster = /$^/, letztes = '';
    this.db.createFunction('ganzes_wort', (_z: number, text: unknown, w: unknown) => {
      if (w !== letztes) { letztes = String(w); muster = new RegExp(`(?<![\\p{L}\\d])${letztes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, 'iu'); }
      return muster.test(String(text)) ? 1 : 0;
    }, { deterministic: true });
    const fassung = `${EINORDNUNG_FASSUNG}:${regelText.length}:${[...regelText].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)}`;
    if (this.lese('einordnung') === fassung) return;
    this.db.transaction(() => {
      this.ordneAlleEin();
      this.setze('einordnung', fassung);
    });
  }

  // ---- Einordnung ----

  private ordneAlleEin(lv?: number): void {
    const titel = new Map(this.alle<{ id: number; eltern_id: number | null; bezeichnung: string }>(`SELECT id, eltern_id, bezeichnung FROM quell_gliederung ${lv === undefined ? '' : 'WHERE lv_id = ?'}`, lv === undefined ? [] : [lv]).map((g) => [g.id, g]));
    const pfade = new Map<number, string[]>();
    const pfad = (id: number | null): string[] => {
      if (id === null) return [];
      let p = pfade.get(id);
      if (!p) { const g = titel.get(id)!; p = [...pfad(g.eltern_id), g.bezeichnung].filter(Boolean); pfade.set(id, p); }
      return p;
    };
    for (const p of this.alle<{ id: number; gliederung_id: number; kurztext: string; langtext: string; einheit: string; art: Positionsart }>(
      `SELECT id, gliederung_id, kurztext, langtext, einheit, art FROM quell_position ${lv === undefined ? '' : 'WHERE lv_id = ?'}`, lv === undefined ? [] : [lv])) {
      const pf = pfad(p.gliederung_id);
      const e = ordneEin({ ...p, pfad: pf }, regeln);
      const hand = (this.db.selectValue('SELECT hand FROM einordnung WHERE position_id = ?', [p.id]) as string | undefined) ?? '{}';
      this.schreibeEinordnung(p.id, e, JSON.parse(hand) as Hand);
      this.db.exec({ sql: 'DELETE FROM suche WHERE rowid = ?', bind: [p.id] });
      this.db.exec({ sql: 'INSERT INTO suche (rowid, name, langtext, titel) VALUES (?, ?, ?, ?)', bind: [p.id, e.name, p.langtext, pf.join('\n')] });
    }
  }

  private schreibeEinordnung(id: number, e: Einordnung, hand: Hand): void {
    const merkmale = { ...e.merkmale, ...hand.merkmale };
    for (const k of Object.keys(merkmale)) if (!merkmale[k]) delete merkmale[k];
    this.db.exec({
      sql: `INSERT INTO einordnung VALUES (?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET name = excluded.name, bereich = excluded.bereich, einheit = excluded.einheit,
            nennweite = excluded.nennweite, merkmale = excluded.merkmale, hand = excluded.hand`,
      bind: [id, e.name, hand.bereich ?? e.bereich, e.einheit, merkmale.Nennweite ?? '', JSON.stringify(merkmale), JSON.stringify(hand)],
    });
  }

  /** Vor dem Neuschreiben eines LV (PDF-Korrektur, Verknüpfung) die Handarbeit des Nutzers merken. */
  protected override leere(lv: number): void {
    this.gemerkt = new Map(this.alle<{ oz: string; kurztext: string; hand: string; gruppe: number | null }>(
      'SELECT p.oz, p.kurztext, e.hand, z.katalog_id AS gruppe FROM quell_position p JOIN einordnung e ON e.position_id = p.id LEFT JOIN katalog_zuordnung z ON z.position_id = p.id WHERE p.lv_id = ?', [lv])
      .map((z) => [`${z.oz}|${z.kurztext}`, z]));
    super.leere(lv);
  }
  protected override schreibeInhalt(lv: number, gl: Gliederung[], meldungen: Meldung[]): void {
    super.schreibeInhalt(lv, gl, meldungen);
    this.ordneAlleEin(lv);
    if (this.gemerkt.size)
      for (const p of this.alle<{ id: number; oz: string; kurztext: string }>('SELECT id, oz, kurztext FROM quell_position WHERE lv_id = ?', [lv])) {
        const g = this.gemerkt.get(`${p.oz}|${p.kurztext}`);
        if (!g) continue;
        if (g.hand !== '{}') this.setzeHand(p.id, JSON.parse(g.hand) as Hand);
        if (g.gruppe !== null && this.passtInGruppe(p.id, g.gruppe)) this.db.exec({ sql: 'INSERT INTO katalog_zuordnung VALUES (?, ?)', bind: [p.id, g.gruppe] });
      }
    this.gemerkt = new Map();
    this.raeumeAuf();
  }
  override loesche(id: number): void { super.loesche(id); this.raeumeAuf(); }

  private passtInGruppe(id: number, gruppe: number): boolean {
    const m = this.kandidaten('WHERE z.katalog_id = ?', [gruppe]), p = this.kandidaten('WHERE p.id = ?', [id])[0]!;
    return m.every((x) => x.einheit === p.einheit);
  }
  /** Gruppen mit weniger als zwei Positionen haben keinen Sinn mehr. */
  private raeumeAuf(): void {
    this.db.exec('DELETE FROM katalog_position WHERE (SELECT count(*) FROM katalog_zuordnung z WHERE z.katalog_id = katalog_position.id) < 2');
  }

  private setzeHand(id: number, hand: Hand): void {
    const p = this.alle<{ gliederung_id: number; kurztext: string; langtext: string; einheit: string; art: Positionsart }>('SELECT * FROM quell_position WHERE id = ?', [id])[0];
    if (!p) throw new Datenfehler('Die Position ist nicht mehr vorhanden.');
    this.schreibeEinordnung(id, ordneEin({ ...p, pfad: this.pfad(p.gliederung_id) }, regeln), hand);
  }
  private pfad(gliederung: number): string[] {
    return this.alle<{ bezeichnung: string }>(`WITH RECURSIVE t(id, eltern_id, bezeichnung, tiefe) AS (SELECT id, eltern_id, bezeichnung, 0 FROM quell_gliederung WHERE id = ?
      UNION ALL SELECT g.id, g.eltern_id, g.bezeichnung, tiefe + 1 FROM quell_gliederung g JOIN t ON g.id = t.eltern_id) SELECT bezeichnung FROM t ORDER BY tiefe DESC`, [gliederung]).map((z) => z.bezeichnung).filter(Boolean);
  }

  /** Speichert Korrekturen. Nur Abweichungen von der automatischen Einordnung werden als Handeingabe geführt. */
  aendereEinordnung(id: number, bereich: string, merkmale: Merkmale): void {
    const p = this.alle<{ gliederung_id: number; kurztext: string; langtext: string; einheit: string; art: Positionsart }>('SELECT * FROM quell_position WHERE id = ?', [id])[0];
    if (!p) throw new Datenfehler('Die Position ist nicht mehr vorhanden.');
    const auto = ordneEin({ ...p, pfad: this.pfad(p.gliederung_id) }, regeln);
    const m: Merkmale = {};
    for (const k of new Set([...Object.keys(auto.merkmale), ...Object.keys(merkmale)])) {
      let w = (merkmale[k] ?? '').trim();
      const dn = k === 'Nennweite' && w.match(/^(?:DN\s*)?(\d{2,4}(?:\/\d{2,4})?)$/i);
      if (dn) w = `DN ${dn[1]}`;
      if (w !== (auto.merkmale[k] ?? '')) m[k] = w;
    }
    const hand: Hand = { ...(bereich !== auto.bereich && { bereich }), ...(Object.keys(m).length && { merkmale: m }) };
    this.db.transaction(() => { this.schreibeEinordnung(id, auto, hand); this.geaendert(); });
  }

  // ---- Suche ----

  filterwerte(): Filterwerte {
    const b = this.alle<{ name: string; n: number }>('SELECT bereich AS name, count(*) AS n FROM einordnung GROUP BY bereich');
    const zahl = (s: string) => Number(s.match(/\d+/)?.[0] ?? 0);
    return {
      bereiche: regeln.bereiche.flatMap((r) => b.filter((x) => x.name === r.name)), ohneBereich: b.find((x) => x.name === '')?.n ?? 0,
      nennweiten: this.alle<{ w: string }>("SELECT DISTINCT nennweite AS w FROM einordnung WHERE nennweite <> ''").map((z) => z.w).sort((x, y) => zahl(x) - zahl(y) || x.localeCompare(y)),
      einheiten: this.alle<{ w: string }>("SELECT DISTINCT einheit AS w FROM einordnung WHERE einheit <> '' ORDER BY w").map((z) => z.w),
    };
  }

  suche(f: Suchfilter): Suchergebnis {
    const wo: string[] = [], bind: SqlValue[] = [];
    let text = f.text;
    // „DN 250“ gezielt im Merkmal suchen, damit Schreibweisen wie „DN250“ gleich behandelt werden.
    text = text.replace(/\bDN\s?(\d{2,4})(?!\d)/gi, (_, n: string) => { wo.push("(' + ' || e.nennweite || ' + ') LIKE ?"); bind.push(`% DN ${n} %`); return ' '; });
    const teile = text.split(/\s+/).filter(Boolean).slice(0, 12);
    const lang = teile.filter((w) => w.length >= 3);
    if (lang.length) { wo.push('p.id IN (SELECT rowid FROM suche WHERE suche MATCH ?)'); bind.push(lang.map((w) => `"${w.replace(/"/g, '""')}"`).join(' AND ')); }
    for (const w of teile.filter((x) => x.length < 3)) { wo.push("ganzes_wort(e.name || ' ' || p.langtext, ?)"); bind.push(w); }
    if (f.bereich) { wo.push('e.bereich = ?'); bind.push(f.bereich === '-' ? '' : f.bereich); }
    if (f.nennweite) { wo.push('e.nennweite = ?'); bind.push(f.nennweite); }
    if (f.einheit) { wo.push('e.einheit = ?'); bind.push(f.einheit); }
    const w = wo.length ? `WHERE ${wo.join(' AND ')}` : '';
    // Treffer im Kurztext vor Treffern im Langtext, dann der jüngste Preisstand.
    const imName = lang.map(() => "(e.name LIKE ? ESCAPE '\\')").join(' + ') || 'NULL';
    return {
      anzahl: Number(this.db.selectValue(`SELECT count(*) ${AUS} ${w}`, bind.length ? bind : undefined)),
      funde: this.alle<Fund>(`SELECT ${FUND} ${AUS} ${w} ORDER BY ${imName} DESC, l.preisstand DESC, p.id LIMIT ${SEITE} OFFSET ?`, [...bind, ...lang.map((x) => `%${x.replace(/[\\%_]/g, '\\$&')}%`), f.ab]),
    };
  }

  katalogDetail(id: number, zielmenge: string | null = null): KatalogDetail {
    const p = this.alle<Fund & { langtext: string; kurztext: string; gliederung_id: number; projekt: string; bieter: string; seite: number | null; merkmale: string; hand: string }>(
      `SELECT ${FUND}, p.langtext, p.kurztext, p.gliederung_id, p.seite, l.bieter, e.merkmale, e.hand, q.name AS projekt ${AUS} JOIN quell_projekt q ON q.id = l.projekt_id WHERE p.id = ?`, [id])[0];
    if (!p) throw new Datenfehler('Die Position ist nicht mehr vorhanden.');
    const mitglieder = p.gruppe === null ? [] : this.alle<Fund>(`SELECT ${FUND} ${AUS} WHERE z.katalog_id = ? ORDER BY l.preisstand DESC, p.id`, [p.gruppe]);
    const ich = this.kandidaten('WHERE p.id = ?', [id])[0]!;
    const aehnlich = this.kandidaten(`WHERE p.id <> ? AND (e.bereich = ? OR e.bereich = '') AND p.art <> 'zuschlag' AND (z.katalog_id IS NULL OR z.katalog_id IS NOT ?)`, [id, ich.bereich, p.gruppe])
      .map((k) => ({ k, w: aehnlichkeit(ich.name, k.name) })).filter((x) => x.w >= 0.5).sort((a, b) => b.w - a.w || a.k.id - b.k.id).slice(0, 8);
    const funde = this.funde(aehnlich.map((x) => x.k.id));
    const { langtext, kurztext, gliederung_id, projekt, bieter, seite, merkmale, hand, ...fund } = p;
    return {
      position: { ...fund, langtext, kurztext, projekt, bieter, seite, pfad: this.pfad(gliederung_id) },
      merkmale: JSON.parse(merkmale) as Merkmale, hand: JSON.parse(hand) as Hand,
      gruppe: p.gruppe === null ? null : { id: p.gruppe, name: this.db.selectValue('SELECT name FROM katalog_position WHERE id = ?', [p.gruppe]) as string, mitglieder },
      aehnliche: aehnlich.map((x) => ({ ...funde.get(x.k.id)!, unterschiede: unterschiede(ich, x.k), gleicheEinheit: ich.einheit === x.k.einheit })),
      preise: p.art === 'zuschlag' ? null : this.preisbild(mitglieder.length ? mitglieder.map((m) => m.id) : [id], p.bereich, zielmenge),
    };
  }

  private kandidaten(wo: string, bind: SqlValue[] = []): Kand[] {
    return this.alle<{ id: number; name: string; bereich: string; einheit: string; merkmale: string; gruppe: number | null }>(
      `SELECT p.id, e.name, e.bereich, e.einheit, e.merkmale, z.katalog_id AS gruppe FROM quell_position p JOIN einordnung e ON e.position_id = p.id LEFT JOIN katalog_zuordnung z ON z.position_id = p.id ${wo}`, bind)
      .map((z) => ({ ...z, merkmale: JSON.parse(z.merkmale) as Merkmale }));
  }
  private funde(ids: number[]): Map<number, Fund> {
    return new Map(this.alle<Fund>(`SELECT ${FUND} ${AUS} WHERE p.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)]).map((f) => [f.id, f]));
  }

  // ---- Zusammenfassen ----

  /** Vorschläge für noch nicht zugeordnete Positionen, auch zur Ergänzung bestehender Gruppen. */
  gruppenVorschlaege(): { anzahl: number; liste: GruppenVorschlag[] } {
    const alle = this.kandidaten("WHERE p.art <> 'zuschlag'");
    const nein = new Set(this.alle<{ a: number; b: number }>('SELECT a, b FROM katalog_abgelehnt').map((z) => `${z.a}|${z.b}`));
    const abgelehnt = (a: number, b: number) => nein.size > 0 && nein.has(a < b ? `${a}|${b}` : `${b}|${a}`);
    // Bestehende Gruppen vertritt ihre erste Position; sie steht vorn und bildet dadurch den Kern.
    const vertreter = new Map<number, Kand>();
    for (const k of alle) if (k.gruppe !== null && !vertreter.has(k.gruppe)) vertreter.set(k.gruppe, k);
    const v = schlageVor([...vertreter.values(), ...alle.filter((k) => k.gruppe === null)], regeln.auswertung.aehnlichkeit, abgelehnt);
    const nachId = new Map(alle.map((k) => [k.id, k]));
    // Zwei vom Nutzer getrennt gebildete Gruppen werden nicht zur Verschmelzung vorgeschlagen.
    const brauchbar = v.filter((x) => x.ids.filter((i) => nachId.get(i)!.gruppe !== null).length <= 1);
    const gezeigt = brauchbar.slice(0, 20), funde = this.funde(gezeigt.flatMap((x) => x.ids));
    return {
      anzahl: brauchbar.length,
      liste: gezeigt.map((x) => {
        const g = x.ids.map((i) => nachId.get(i)!.gruppe).find((i) => i !== null) ?? null;
        return { aehnlichkeit: x.aehnlichkeit, gruppe: g, positionen: x.ids.map((i) => funde.get(i)!), name: g === null ? nachId.get(x.ids[0]!)!.name : this.db.selectValue('SELECT name FROM katalog_position WHERE id = ?', [g]) as string };
      }),
    };
  }

  /** Führt nur nach Bestätigung zusammen. Verschiedene Einheiten sind auch von Hand gesperrt. */
  fasseZusammen(ids: number[], name: string): number {
    const k = this.kandidaten('WHERE p.id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)]);
    if (k.length < 2) throw new Datenfehler('Zum Zusammenfassen braucht es mindestens zwei Positionen.');
    if (new Set(k.map((x) => x.einheit)).size > 1) throw new Datenfehler('Positionen mit verschiedenen Einheiten lassen sich nicht zusammenfassen, ihre Preise sind nicht vergleichbar.');
    const gruppen = [...new Set(k.map((x) => x.gruppe).filter((g): g is number => g !== null))];
    if (gruppen.length > 1) throw new Datenfehler('Die Positionen gehören bereits zu verschiedenen Zusammenfassungen. Bitte lösen Sie eine davon zuerst auf.');
    if (gruppen.length) {
      const e = this.kandidaten('WHERE z.katalog_id = ?', [gruppen[0]!])[0]!;
      if (e.einheit !== k[0]!.einheit) throw new Datenfehler('Positionen mit verschiedenen Einheiten lassen sich nicht zusammenfassen, ihre Preise sind nicht vergleichbar.');
    }
    return this.db.transaction(() => {
      const g = gruppen[0] ?? this.fuege('INSERT INTO katalog_position (name) VALUES (?)', [name.trim() || k[0]!.name]);
      for (const x of k) if (x.gruppe === null) this.db.exec({ sql: 'INSERT INTO katalog_zuordnung VALUES (?, ?)', bind: [x.id, g] });
      this.geaendert();
      return g;
    });
  }
  lehneAb(ids: number[]): void {
    this.db.transaction(() => {
      const s = [...ids].sort((a, b) => a - b);
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) this.db.exec({ sql: 'INSERT OR IGNORE INTO katalog_abgelehnt VALUES (?, ?)', bind: [s[i]!, s[j]!] });
      this.geaendert();
    });
  }
  /** Nimmt eine Position heraus und merkt sich das, damit sie nicht sofort wieder vorgeschlagen wird. */
  loeseAusGruppe(id: number): void {
    const g = this.db.selectValue('SELECT katalog_id FROM katalog_zuordnung WHERE position_id = ?', [id]) as number | undefined;
    if (g === undefined) return;
    const rest = this.alle<{ id: number }>('SELECT position_id AS id FROM katalog_zuordnung WHERE katalog_id = ? AND position_id <> ?', [g, id]);
    this.db.transaction(() => {
      this.db.exec({ sql: 'DELETE FROM katalog_zuordnung WHERE position_id = ?', bind: [id] });
      for (const r of rest) this.db.exec({ sql: 'INSERT OR IGNORE INTO katalog_abgelehnt VALUES (?, ?)', bind: [Math.min(id, r.id), Math.max(id, r.id)] });
      this.raeumeAuf();
      this.geaendert();
    });
  }

  // ---- Preise ----

  private reihen(): Map<string, Indexreihe> {
    const m = new Map<string, Indexreihe>();
    for (const z of this.alle<{ reihe: string; basisjahr: string; quartal: string; wert: string }>('SELECT * FROM preisindex ORDER BY reihe, basisjahr, quartal')) {
      const n = reihenname(z), r = m.get(n) ?? new Map<string, string>();
      m.set(n, r.set(z.quartal, z.wert));
    }
    return m;
  }

  protected preisbild(ids: number[], bereich: string, zielmenge: string | null): Preisbild {
    const e = this.preiseinstellung(), reihe = e.zuordnung[bereich] || e.standard, index = this.reihen().get(reihe) ?? null;
    const zeilen = this.alle<{ id: number; lvId: number; lv: string; projekt: string; projektId: number; oz: string; preisart: Preisart; preisstand: string; menge: string | null; ep: string }>(
      `SELECT p.id, l.id AS lvId, l.bezeichnung AS lv, q.name AS projekt, q.id AS projektId, p.oz, l.preisart, coalesce(l.preisstand, '') AS preisstand, p.menge, p.ep
       FROM quell_position p JOIN quell_lv l ON l.id = p.lv_id JOIN quell_projekt q ON q.id = l.projekt_id
       WHERE p.ep IS NOT NULL AND l.preisart <> 'ohne' AND p.id IN (SELECT value FROM json_each(?)) ORDER BY l.preisstand DESC, p.id`, [JSON.stringify(ids)]);
    const preise: Preis[] = zeilen.map((z) => ({
      positionId: z.id, projekt: String(z.projektId), lvId: z.lvId, preisart: z.preisart as Preis['preisart'], preisstand: z.preisstand,
      ep: new Dez(z.ep), menge: z.menge === null ? null : new Dez(z.menge), hochrechnung: rechneFaktor(index, quartalAus(z.preisstand), e.ziel),
    }));
    const a = werteAus(preise, regeln.auswertung, e.medianart, zielmenge === null ? null : new Dez(zielmenge));
    return {
      zeilen: a.einzelwerte.map((w, i) => {
        const { projektId: _, ...z } = zeilen[i]!, h = w.preis.hochrechnung;
        return { ...z, wert: w.wert.toFixed(2), faktor: h && h.faktor.toFixed(4), von: h?.von ?? '', nach: h?.nach ?? '', zaehlt: w.zaehlt, ausreisser: w.ausreisser };
      }),
      anzahlPreise: a.anzahlPreise, anzahlWerte: a.anzahlWerte, min: a.min?.toFixed(2) ?? null, median: a.median?.toFixed(2) ?? null, max: a.max?.toFixed(2) ?? null,
      juengster: a.juengster && { ep: alsText(a.juengster.ep)!, preisstand: a.juengster.preisstand }, warnungen: a.warnungen, medianart: e.medianart, ziel: e.ziel, reihe: index ? reihe : '',
    };
  }

  preiseinstellung(): Preiseinstellung {
    const fest = this.lese('index_ziel') ?? '';
    return {
      medianart: this.lese('medianart') === 'alle' ? 'alle' : 'projekt', ziel: fest || quartalAus(this.heute())!, zielFest: fest !== '',
      standard: this.lese('index_standard') ?? '', zuordnung: JSON.parse(this.lese('index_zuordnung') ?? '{}') as Record<string, string>,
      reihen: [...this.reihen()].map(([name, r]) => { const q = [...r.keys()].sort(); return { name, von: q[0]!, bis: q.at(-1)!, n: q.length }; }),
      bereiche: regeln.bereiche.map((b) => b.name), regelstatus: regeln.status,
    };
  }
  aenderePreiseinstellung(e: { medianart: Medianart; ziel: string; standard: string; zuordnung: Record<string, string> }): void {
    if (e.ziel && !/^\d{4}-Q[1-4]$/.test(e.ziel)) throw new Datenfehler('Der Preisstand ist ungültig.');
    this.db.transaction(() => {
      this.setze('medianart', e.medianart); this.setze('index_ziel', e.ziel); this.setze('index_standard', e.standard); this.setze('index_zuordnung', JSON.stringify(e.zuordnung));
      this.geaendert();
    });
  }
  /** Ergänzt oder aktualisiert Indexwerte aus einer CSV-Datei. */
  importiereIndex(text: string): number {
    let w;
    try { w = leseIndexCsv(text); } catch (f) { throw f instanceof IndexFehler ? new Datenfehler(f.message) : f; }
    this.db.transaction(() => {
      for (const x of w) this.db.exec({ sql: 'INSERT INTO preisindex VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET wert = excluded.wert', bind: [x.reihe, x.basisjahr, x.quartal, x.wert] });
      // Die einzige Reihe gilt für alles, solange nichts anderes gewählt ist.
      const r = [...this.reihen().keys()];
      if (r.length === 1 && !this.lese('index_standard')) this.setze('index_standard', r[0]!);
      this.geaendert();
    });
    return w.length;
  }
  loescheIndex(): void {
    this.db.transaction(() => { this.db.exec('DELETE FROM preisindex'); this.setze('index_standard', ''); this.setze('index_zuordnung', '{}'); this.geaendert(); });
  }
}

export const MERKMALNAMEN = [...ZAHLENMERKMALE, ...regeln.merkmale.map((m) => m.name)];
