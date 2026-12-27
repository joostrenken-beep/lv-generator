import fragenText from '../../regeln/fragen.yaml?raw';
import langtextText from '../../regeln/langtexte.yaml?raw';
import leistungenText from '../../regeln/leistungen.yaml?raw';
import mengenText from '../../regeln/mengen.yaml?raw';
import preisText from '../../regeln/preisannahmen.yaml?raw';
import { BEISPIEL_KOMBI, BEISPIEL_STAND } from '../beispiel/projekt.ts';
import type { Merkmale } from '../kern/katalog/einordnung.ts';
import { type Auswahl, begruende, type Quelle, waehle } from '../kern/lv/auswahl.ts';
import { type Bedarf, berechne, type Nachweis } from '../kern/lv/berechnung.ts';
import type { Antworten, Frage } from '../kern/lv/fragen.ts';
import { leseHaltungsliste } from '../kern/lv/haltungsliste.ts';
import { erzeugeKurztext, erzeugeLangtext, type Langtexte, leseLangtexte, platzhalter, vorlagenfehler } from '../kern/lv/langtext.ts';
import { lesePreisannahmen, nimmPreisAn, type Preisstufe } from '../kern/lv/preisannahme.ts';
import { leseRegelwerk, type Regelwerk } from '../kern/lv/regelwerk.ts';
import { type Alternative, type Haltung, type Herkunft, type LvEntwurf, type LvPosition, type LvTitel, PLAN_LEER, type Stand, STAND_LEER } from '../kern/lv/stand.ts';
import { alsText, Dez, leseDeutscheZahl, menge as zeige } from '../kern/zahl.ts';
import { Datenfehler } from './fehler.ts';
import { KatalogDienst } from './katalog.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const vorgabe = leseRegelwerk(fragenText, mengenText, leistungenText);
const preisvorgabe = lesePreisannahmen(preisText, vorgabe.leistungen);
const langtextvorlagen = leseLangtexte(langtextText, vorgabe.leistungen, vorgabe.fragen);
const MAX_VERLAUF = 30;
const STUFEN = 'tiefenstufen';

export interface ProjektZeile { id: number; name: string; geaendertAm: string; haltungen: number; positionen: number }
export interface ProjektDetail { id: number; name: string; stand: Stand; planName: string | null; rueckgaengig: boolean; veraltet: boolean }
export interface Regelwert { name: string; text: string; einheit: string; vorgabe: string; wert: string; geprueft: boolean }
export interface Langtextvorlage { leistung: string; titel: string; name: string; vorgabe: string; text: string; geprueft: boolean }

/** Werte, die eine neue Fassung der App hinzugefügt hat, machen ein vorhandenes LV nicht veraltet. */
function nurBekannte(neu: LvEntwurf['grundlage'], alt: LvEntwurf['grundlage']): LvEntwurf['grundlage'] {
  const f = (n: Record<string, string>, a: Record<string, string>) => Object.fromEntries(Object.entries(n).filter(([k]) => k in a));
  return { ...neu, werte: f(neu.werte, alt.werte), ...(neu.preisannahmen && alt.preisannahmen ? { preisannahmen: f(neu.preisannahmen, alt.preisannahmen) } : {}) };
}

/** Erweitert den Datendienst um neue Projekte: Antworten, Haltungen, Plan und LV-Entwurf. */
export class ProjektDienst extends KatalogDienst {
  // ---- Regeln ----

  fragen(): Frage[] { return vorgabe.fragen; }

  regelwerte(): Regelwert[] {
    const stufen = vorgabe.tiefenstufen.map((t) => zeige(t)).join('; ');
    return [...vorgabe.werte.map((w) => ({ name: w.name, text: w.text, einheit: w.einheit, vorgabe: alsText(w.wert)!.replace('.', ',') })), { name: STUFEN, text: 'Grenzen der Tiefenstufen, getrennt durch Semikolon', einheit: 'm', vorgabe: stufen }]
      .map(this.mitHand());
  }
  /** Preise für Leistungen, zu denen die Quell-LVs nichts hergeben. */
  preisannahmen(): Regelwert[] {
    return preisvorgabe.map((p) => ({ name: p.schluessel, text: p.text, einheit: `€ je ${p.einheit}`, vorgabe: zeige(p.preis) })).map(this.mitHand());
  }
  private mitHand(): (w: Omit<Regelwert, 'wert' | 'geprueft'>) => Regelwert {
    const hand = new Map(this.alle<{ name: string; wert: string | null; geprueft: number }>('SELECT * FROM regelwert').map((z) => [z.name, z]));
    return (w) => { const h = hand.get(w.name); return { ...w, wert: h?.wert ?? w.vorgabe, geprueft: h?.geprueft === 1 }; };
  }
  private preisstufen(): Preisstufe[] {
    const w = new Map(this.preisannahmen().map((x) => [x.name, x.wert]));
    return preisvorgabe.map((p) => ({ ...p, preis: leseDeutscheZahl(w.get(p.schluessel)) ?? p.preis }));
  }
  /** Leerer Text stellt die Vorgabe wieder her. */
  aendereRegelwert(name: string, wert: string, geprueft: boolean): void {
    const w = [...this.regelwerte(), ...this.preisannahmen()].find((x) => x.name === name);
    if (!w) throw new Datenfehler('Diesen Regelwert gibt es nicht.');
    const t = wert.trim();
    if (t && name === STUFEN) {
      const z = t.split(';').map((x) => leseDeutscheZahl(x));
      if (z.some((x, i) => !x || !x.gt(i ? z[i - 1] ?? 0 : 0))) throw new Datenfehler('Bitte aufsteigende Zahlen mit Semikolon trennen, zum Beispiel 1,75; 3,50; 5,00.');
    } else if (t) {
      const z = leseDeutscheZahl(t);
      if (!z || z.lt(0)) throw new Datenfehler(`„${t}“ ist keine gültige Zahl (Schreibweise 0,35).`);
      if (z.isZero() && name.startsWith('preis:')) throw new Datenfehler('Der Preis muss größer als 0 sein.');
    }
    this.db.exec({ sql: 'INSERT INTO regelwert VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET wert = excluded.wert, geprueft = excluded.geprueft', bind: [name, t && t !== w.vorgabe ? t : null, geprueft ? 1 : 0] });
    this.geaendert();
  }
  // ---- Langtextvorlagen ----

  langtextvorlagen(): Langtextvorlage[] {
    const eigen = new Map(this.alle<{ leistung: string; text: string | null; geprueft: string | null }>('SELECT * FROM langtextvorlage').map((z) => [z.leistung, z]));
    return vorgabe.leistungen.flatMap((l) => {
      const v = langtextvorlagen.get(l.id), e = eigen.get(l.id), text = e?.text ?? v;
      return v && text ? [{ leistung: l.id, titel: l.titel, name: [l.text, ...(l.wenn?.wiederherstellung ?? [])].join(', '), vorgabe: v, text, geprueft: e?.geprueft === text }] : [];
    });
  }
  platzhalter(): { name: string; text: string }[] { return platzhalter(vorgabe.fragen); }
  /** Leerer Text stellt die Vorgabe wieder her. Eine Freigabe gilt sofort auch in vorhandenen LVs, wenn der Text dort unverändert ist. */
  aendereLangtextvorlage(leistung: string, text: string, geprueft: boolean): void {
    const v = langtextvorlagen.get(leistung), t = text.replace(/\r\n?/g, '\n').trim() || v;
    if (!v || !t) throw new Datenfehler('Diese Vorlage gibt es nicht.');
    const f = vorlagenfehler(t, vorgabe.fragen);
    if (f) throw new Datenfehler(`${f} Die Vorlage ist nicht gespeichert.`);
    this.db.transaction(() => {
      this.db.exec({ sql: 'INSERT INTO langtextvorlage VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET text = excluded.text, geprueft = excluded.geprueft', bind: [leistung, t === v ? null : t, geprueft ? t : null] });
      if (geprueft) for (const p of this.alle<{ id: number; stand: string }>('SELECT id, stand FROM projekt')) {
        const neu = JSON.stringify(this.mitFreigaben(JSON.parse(p.stand) as Stand));
        if (neu !== p.stand) this.db.exec({ sql: 'UPDATE projekt SET stand = ? WHERE id = ?', bind: [neu, p.id] });
      }
      this.geaendert();
    });
  }
  /** Gibt die Vorlage dieser Position frei. Nur möglich, solange die Position genau den Text der Vorlage trägt. */
  gibVorlageFrei(id: number, position: string): ProjektDetail {
    const s = this.stand(id), p = s.lv?.titel.flatMap((t) => t.positionen).find((x) => x.id === position);
    const v = this.langtextvorlagen().find((x) => x.leistung === p?.leistung);
    if (!p || !v || !this.vorlagentexte(s).get(p.id)?.(p)) throw new Datenfehler('Der Text entspricht nicht mehr der Vorlage. Bitte nur diesen Text bestätigen oder das LV neu berechnen.');
    this.aendereLangtextvorlage(v.leistung, v.text, true);
    return this.projekt(id);
  }
  private texte(): Langtexte { return new Map(this.langtextvorlagen().map((v) => [v.leistung, v.text])); }
  /** Je Position des Bedarfs eine Prüfung, ob ihr Text unverändert aus der heutigen Vorlage stammt. */
  private vorlagentexte(s: Stand): Map<string, (p: LvPosition) => boolean> {
    const g = s.lv?.grundlage, texte = this.texte();
    return new Map((g ? berechne(this.mitWerten(g.werte, g.tiefenstufen), g.antworten, g.haltungen).bedarf : []).map((b) => {
      const kurz = erzeugeKurztext(b), lang = erzeugeLangtext(b, g!.antworten, texte);
      return [b.id, (p) => p.neu && p.kurztext === kurz && p.langtext === lang];
    }));
  }
  /** Bestätigt alle Texte, die unverändert aus einer freigegebenen Vorlage stammen. */
  private mitFreigaben(s: Stand): Stand {
    const frei = new Set(this.langtextvorlagen().filter((v) => v.geprueft).map((v) => v.leistung));
    if (!s.lv || !frei.size) return s;
    const passt = this.vorlagentexte(s);
    return { ...s, lv: { ...s.lv, titel: s.lv.titel.map((t) => ({ ...t, positionen: t.positionen.map((p) => (!p.textGeprueft && p.leistung !== null && frei.has(p.leistung) && passt.get(p.id)?.(p) ? { ...p, textGeprueft: true } : p)) })) } };
  }

  private regelwerk(): Regelwerk {
    const w = new Map(this.regelwerte().map((x) => [x.name, x.wert]));
    return this.mitWerten(Object.fromEntries(vorgabe.werte.map((x) => [x.name, alsText(leseDeutscheZahl(w.get(x.name)))!])), w.get(STUFEN)!.split(';').map((x) => alsText(leseDeutscheZahl(x))!));
  }
  private mitWerten(werte: Record<string, string>, stufen: string[]): Regelwerk {
    return { ...vorgabe, werte: vorgabe.werte.map((x) => ({ ...x, wert: werte[x.name] ? new Dez(werte[x.name]!) : x.wert })), tiefenstufen: stufen.map((x) => new Dez(x)) };
  }
  private eigeneVorlagen(): true | Record<string, string> {
    const e = this.langtextvorlagen().filter((v) => v.text !== v.vorgabe);
    return e.length ? Object.fromEntries(e.map((v) => [v.leistung, v.text])) : true;
  }
  private grundlage(r: Regelwerk, s: Stand): LvEntwurf['grundlage'] {
    return { antworten: s.antworten, haltungen: s.haltungen, werte: Object.fromEntries(r.werte.map((w) => [w.name, alsText(w.wert)!])), tiefenstufen: r.tiefenstufen.map((t) => alsText(t)!), preisannahmen: Object.fromEntries(this.preisstufen().map((p) => [p.schluessel, alsText(p.preis)!])), langtexte: this.eigeneVorlagen() };
  }

  // ---- Projekte ----

  projektListe(): ProjektZeile[] {
    return this.alle<{ id: number; name: string; stand: string; geaendert_am: string }>('SELECT * FROM projekt ORDER BY geaendert_am DESC, id DESC').map((p) => {
      const s = JSON.parse(p.stand) as Stand;
      return { id: p.id, name: p.name, geaendertAm: p.geaendert_am, haltungen: s.haltungen.length, positionen: s.lv?.titel.reduce((n, t) => n + t.positionen.length, 0) ?? 0 };
    });
  }
  private stand(id: number): Stand {
    const s = this.db.selectValue('SELECT stand FROM projekt WHERE id = ?', [id]) as string | undefined;
    if (!s) throw new Datenfehler('Das Projekt ist nicht mehr vorhanden.');
    return JSON.parse(s) as Stand;
  }
  projekt(id: number): ProjektDetail {
    const stand = this.stand(id);
    return {
      id, stand, name: this.db.selectValue('SELECT name FROM projekt WHERE id = ?', [id]) as string,
      planName: (this.db.selectValue('SELECT name FROM projekt_plan WHERE projekt_id = ?', [id]) as string | undefined) ?? null,
      rueckgaengig: Number(this.db.selectValue('SELECT count(*) FROM projekt_verlauf WHERE projekt_id = ?', [id])) > 0,
      veraltet: stand.lv !== null && JSON.stringify(stand.lv.grundlage) !== JSON.stringify(nurBekannte(this.grundlage(this.regelwerk(), stand), stand.lv.grundlage)),
    };
  }
  legeProjektAn(name: string, vorlage: number | null = null): number {
    if (!name.trim()) throw new Datenfehler('Bitte geben Sie einen Namen für die Maßnahme an.');
    const v = vorlage === null ? undefined : this.db.selectValue('SELECT antworten FROM vorlage WHERE id = ?', [vorlage]) as string | undefined;
    return this.neuesProjekt(name.trim(), { ...STAND_LEER, antworten: v ? JSON.parse(v) as Antworten : {} });
  }
  legeBeispielAn(mitSanierung = false): number { return mitSanierung ? this.neuesProjekt('Beispiel Kanalbau und Sanierung (erfunden)', BEISPIEL_KOMBI) : this.neuesProjekt('Beispiel Kanalbau (erfunden)', BEISPIEL_STAND); }
  private neuesProjekt(name: string, s: Stand): number {
    const id = this.fuege('INSERT INTO projekt (name, stand, geaendert_am) VALUES (?, ?, ?)', [name, JSON.stringify(s), new Date().toISOString()]);
    this.geaendert();
    return id;
  }
  benenneProjekt(id: number, name: string): void {
    if (!name.trim()) throw new Datenfehler('Bitte geben Sie einen Namen für die Maßnahme an.');
    this.db.exec({ sql: 'UPDATE projekt SET name = ? WHERE id = ?', bind: [name.trim(), id] });
    this.geaendert();
  }
  loescheProjekt(id: number): void { this.db.exec({ sql: 'DELETE FROM projekt WHERE id = ?', bind: [id] }); this.db.exec({ sql: 'DELETE FROM einstellung WHERE schluessel = ?', bind: [`copilot:${id}`] }); this.geaendert(); }

  /** Ersetzt die genannten Teile des Arbeitsstandes und merkt sich den vorigen. */
  speichereStand(id: number, teil: Partial<Stand>): ProjektDetail {
    const alt = this.stand(id), neu = { ...alt, ...teil };
    if (JSON.stringify(alt) === JSON.stringify(neu)) return this.projekt(id);
    this.db.transaction(() => {
      this.fuege('INSERT INTO projekt_verlauf (projekt_id, stand) VALUES (?, ?)', [id, JSON.stringify(alt)]);
      this.db.exec({ sql: 'DELETE FROM projekt_verlauf WHERE projekt_id = ? AND id NOT IN (SELECT id FROM projekt_verlauf WHERE projekt_id = ? ORDER BY id DESC LIMIT ?)', bind: [id, id, MAX_VERLAUF] });
      this.db.exec({ sql: 'UPDATE projekt SET stand = ?, geaendert_am = ? WHERE id = ?', bind: [JSON.stringify(neu), new Date().toISOString(), id] });
      this.geaendert();
    });
    return this.projekt(id);
  }
  macheRueckgaengig(id: number): ProjektDetail {
    const v = this.alle<{ id: number; stand: string }>('SELECT id, stand FROM projekt_verlauf WHERE projekt_id = ? ORDER BY id DESC LIMIT 1', [id])[0];
    if (v) this.db.transaction(() => {
      this.db.exec({ sql: 'UPDATE projekt SET stand = ? WHERE id = ?', bind: [JSON.stringify(this.mitFreigaben(JSON.parse(v.stand) as Stand)), id] });
      this.db.exec({ sql: 'DELETE FROM projekt_verlauf WHERE id = ?', bind: [v.id] });
      this.geaendert();
    });
    return this.projekt(id);
  }

  vorlagen(): { id: number; name: string }[] { return this.alle('SELECT id, name FROM vorlage ORDER BY name'); }
  /** Eine Vorlage enthält nur Antworten, keine Haltungen, keinen Ort. */
  speichereVorlage(id: number, name: string): void {
    if (!name.trim()) throw new Datenfehler('Bitte geben Sie der Vorlage einen Namen.');
    const { ort: _, ...a } = this.stand(id).antworten;
    this.db.exec({ sql: 'INSERT INTO vorlage (name, antworten) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET antworten = excluded.antworten', bind: [name.trim(), JSON.stringify(a)] });
    this.geaendert();
  }
  loescheVorlage(id: number): void { this.db.exec({ sql: 'DELETE FROM vorlage WHERE id = ?', bind: [id] }); this.geaendert(); }

  planDatei(id: number): { name: string; bytes: Bytes } | null {
    const z = this.alle<{ name: string; inhalt: Bytes }>('SELECT name, inhalt FROM projekt_plan WHERE projekt_id = ?', [id])[0];
    return z ? { name: z.name, bytes: z.inhalt } : null;
  }
  /** Ein neuer Plan verwirft die Eintragungen im alten. Übernommene Haltungen bleiben. */
  speicherePlan(id: number, name: string, bytes: Bytes): ProjektDetail {
    this.db.transaction(() => {
      this.db.exec({ sql: 'INSERT INTO projekt_plan VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name, inhalt = excluded.inhalt', bind: [id, name, bytes] });
      // Frühere Eintragungen passen nicht zum neuen Bild, deshalb auch aus dem Verlauf nehmen.
      this.db.exec({ sql: "UPDATE projekt_verlauf SET stand = json_set(stand, '$.plan', json(?)) WHERE projekt_id = ?", bind: [JSON.stringify(PLAN_LEER), id] });
      this.db.exec({ sql: "UPDATE projekt SET stand = json_set(stand, '$.plan', json(?)) WHERE id = ?", bind: [JSON.stringify(PLAN_LEER), id] });
      this.geaendert();
    });
    return this.projekt(id);
  }
  liesHaltungsliste(bytes: Bytes): Omit<Haltung, 'id'>[] { return leseHaltungsliste(bytes); }

  // ---- LV-Entwurf ----

  private quellen(): Quelle[] {
    return this.alle<{ id: number; name: string; einheit: string; merkmale: string; preisstand: string; hatPreis: number }>(
      `SELECT p.id, e.name, e.einheit, e.merkmale, coalesce(l.preisstand, '') AS preisstand, p.ep IS NOT NULL AND l.preisart IN ('angebot', 'auftrag') AS hatPreis
       FROM quell_position p JOIN einordnung e ON e.position_id = p.id JOIN quell_lv l ON l.id = p.lv_id WHERE p.art NOT IN ('zuschlag', 'stundenlohn')`)
      .map((z) => ({ ...z, hatPreis: !!z.hatPreis, merkmale: JSON.parse(z.merkmale) as Merkmale }));
  }
  private quelle(id: number): (Herkunft & { name: string; langtext: string; einheit: string; bereich: string }) | null {
    return this.alle<Herkunft & { name: string; langtext: string; einheit: string; bereich: string }>(
      `SELECT p.id, l.bezeichnung AS lv, q.name AS projekt, p.oz, coalesce(l.preisstand, '') AS preisstand, p.ep, e.name, p.langtext, e.einheit, e.bereich
       FROM quell_position p JOIN einordnung e ON e.position_id = p.id JOIN quell_lv l ON l.id = p.lv_id JOIN quell_projekt q ON q.id = l.projekt_id WHERE p.id = ?`, [id])[0] ?? null;
  }

  /** Text, Herkunft und Preisvorschlag einer Quellposition für die gegebene Menge. */
  private ausQuelle(id: number, menge: string | null): Pick<LvPosition, 'kurztext' | 'langtext' | 'einheit' | 'ep' | 'neu' | 'herkunft' | 'preisgrund' | 'hinweise'> | null {
    const q = this.quelle(id);
    if (!q) return null;
    const g = this.db.selectValue('SELECT katalog_id FROM katalog_zuordnung WHERE position_id = ?', [id]) as number | undefined;
    const ids = g === undefined ? [id] : this.alle<{ id: number }>('SELECT position_id AS id FROM katalog_zuordnung WHERE katalog_id = ?', [g]).map((z) => z.id);
    const b = this.preisbild(ids, q.bereich, menge);
    const hinweise = [...b.warnungen];
    if (q.einheit === 'psch' && b.median !== null) hinweise.push('Pauschalpreise hängen von der Größe der Maßnahme ab. Bitte prüfen.');
    const n = b.anzahlWerte, was = b.medianart === 'projekt' ? (n === 1 ? 'Projekt' : 'Projekten') : n === 1 ? 'Preis' : 'Preisen';
    return {
      kurztext: q.name, langtext: q.langtext, einheit: q.einheit, ep: b.median, neu: false,
      herkunft: { id: q.id, lv: q.lv, projekt: q.projekt, oz: q.oz, preisstand: q.preisstand, ep: q.ep }, hinweise,
      preisgrund: b.median === null ? 'Kein Marktpreis vorhanden.' : `Median aus ${n} ${was}${b.reihe ? `, hochgerechnet auf ${b.ziel.slice(6)}. Quartal ${b.ziel.slice(0, 4)}` : ', nicht hochgerechnet'}.`,
    };
  }

  private alternativen(a: Auswahl): Alternative[] {
    return a.alternativen.flatMap((w) => {
      const q = this.quelle(w.id);
      return q ? [{ id: q.id, name: q.name, lv: q.lv, oz: q.oz, preisstand: q.preisstand, ep: q.ep, hinweis: [...w.gegen, ...w.offen].join(', ') }] : [];
    });
  }

  private baue(b: Bedarf, quellen: Quelle[], antworten: Antworten, texte: Langtexte): LvPosition {
    const a = waehle(b, quellen), menge = alsText(b.menge);
    const q = a.gewaehlt && this.ausQuelle(a.gewaehlt.id, menge);
    // Der Median zählt nur bestätigte Zusammenfassungen. Auf ungenutzte Preise hinweisen.
    const gruppe = (i: number) => this.db.selectValue('SELECT katalog_id FROM katalog_zuordnung WHERE position_id = ?', [i]) as number | undefined;
    const eigene = a.gewaehlt ? gruppe(a.gewaehlt.id) : undefined;
    const ungenutzt = a.gleiche.filter((i) => eigene === undefined || gruppe(i) !== eigene).length;
    return {
      id: b.id, leistung: b.leistung.id, menge, kurztext: erzeugeKurztext(b), langtext: erzeugeLangtext(b, antworten, texte), einheit: b.leistung.einheit, ep: null,
      neu: true, textGeprueft: false, herkunft: null, preisgrund: 'Kein Preis vorhanden.', hand: [], alternativen: this.alternativen(a), grund: begruende(b, a),
      ...(q ?? {}), hinweise: [...b.fehlt.map((f) => `Menge fehlt. Unbekannt: ${f}.`), ...b.hinweise, ...(ungenutzt ? [`${ungenutzt} gleich lautende ${ungenutzt === 1 ? 'Position ist' : 'Positionen sind'} noch nicht zusammengefasst und ${ungenutzt === 1 ? 'fehlt' : 'fehlen'} im Median.`] : []), ...(a.gewaehlt?.offen ?? []).map((o) => `${o}.`), ...(q?.hinweise ?? [])],
    };
  }

  /** Schließt eine Preislücke sichtbar: erst eine eigene Schätzung aus dem Quell-LV, sonst die hinterlegte Annahme. */
  private schliessePreisluecke(p: LvPosition, b: Bedarf | undefined, stufen: Preisstufe[]): LvPosition {
    if (p.ep !== null || p.hand.includes('ep')) return p;
    if (p.herkunft?.ep) return { ...p, ep: p.herkunft.ep, preisAnnahme: true, preisgrund: 'Angenommen: eigene Schätzung aus dem Quell-LV, kein Marktpreis. Bitte prüfen.' };
    // Eine andere Einheit macht den hinterlegten Preis unbrauchbar.
    const a = b && b.leistung.einheit === p.einheit ? nimmPreisAn(b, stufen) : null;
    return a ? { ...p, ep: alsText(a.preis), preisAnnahme: true, preisgrund: `Angenommen, weil die Quell-LVs keinen passenden Preis enthalten. Bitte prüfen.${a.stufe && ` ${a.stufe}`}` } : p;
  }

  /** Bildet das LV aus Antworten und Haltungen. Von Hand geänderte, ergänzte und gelöschte Positionen bleiben so. */
  erzeugeLv(id: number): ProjektDetail {
    const s = this.stand(id), r = this.regelwerk();
    if (!s.haltungen.length) throw new Datenfehler('Bitte tragen Sie zuerst mindestens eine Haltung ein.');
    const { bedarf, offen } = berechne(r, s.antworten, s.haltungen);
    const texte = this.texte(), stufen = this.preisstufen(), quellen = this.quellen(), alt = new Map(s.lv?.titel.flatMap((t) => t.positionen.map((p) => [p.id, p] as const)) ?? []);
    const geloescht = s.lv?.geloescht ?? [], titel: LvTitel[] = [];
    const finde = (los: string, name: string): LvTitel => {
      let t = titel.find((x) => x.los === los && x.name === name);
      if (!t) titel.push(t = { id: `${los}|${name}`, los, name, positionen: [] });
      return t;
    };
    for (const b of bedarf) {
      if (geloescht.includes(b.id)) continue;
      let p = this.baue(b, quellen, s.antworten, texte);
      const v = alt.get(b.id);
      if (v?.hand.length) {
        if (v.hand.includes('menge')) p.menge = v.menge;
        if (v.hand.includes('quelle') && v.herkunft) p = { ...p, ...(this.ausQuelle(v.herkunft.id, p.menge) ?? { ...v, hinweise: v.hinweise }), id: p.id, menge: p.menge, grund: v.grund };
        if (v.hand.includes('text')) Object.assign(p, { kurztext: v.kurztext, langtext: v.langtext || (p.neu ? p.langtext : ''), einheit: v.einheit, ...(v.kiText ? { kiText: true, neu: true } : {}) });
        if (v.hand.includes('ep')) Object.assign(p, { ep: v.ep, preisgrund: v.preisgrund });
        p.hand = v.hand;
      }
      p = this.schliessePreisluecke(p, b, stufen);
      if (v?.textGeprueft && v.kurztext === p.kurztext && v.langtext === p.langtext) p.textGeprueft = true;
      finde(b.los, b.leistung.titel).positionen.push(p);
    }
    for (const t of s.lv?.titel ?? []) {
      const eigene = t.positionen.filter((p) => p.leistung === null);
      if (eigene.length) finde(t.los, t.name).positionen.push(...eigene);
    }
    // Eine Handänderung an einer Position, die es nicht mehr gibt, nicht still verlieren.
    const da = new Set(bedarf.map((b) => b.id));
    for (const v of alt.values()) if (v.leistung !== null && v.hand.length && !da.has(v.id)) offen.push({ art: 'hinweis', text: `„${v.kurztext}“ war von Hand geändert und ist nach den neuen Angaben entfallen. Mit „Rückgängig“ kommt sie zurück.` });
    return this.speichereStand(id, { lv: this.mitFreigaben({ ...s, lv: { titel, offen, geloescht, grundlage: this.grundlage(r, s) } }).lv });
  }

  /** Vergleicht das LV mit dem, was die heutigen Angaben verlangen. Auch von Hand gelöschte Positionen gelten als fehlend. */
  protected abgleich(s: Stand): { fehlt: string[]; ueberzaehlig: Set<string> } {
    if (!s.lv || !s.haltungen.length) return { fehlt: [], ueberzaehlig: new Set() };
    const { bedarf } = berechne(this.regelwerk(), s.antworten, s.haltungen), soll = new Set(bedarf.map((b) => b.id)), alle = s.lv.titel.flatMap((t) => t.positionen), ist = new Set(alle.map((p) => p.id));
    return { fehlt: bedarf.filter((b) => !ist.has(b.id)).map((b) => [erzeugeKurztext(b), b.los].filter(Boolean).join(', ')), ueberzaehlig: new Set(alle.filter((p) => p.leistung !== null && !soll.has(p.id)).map((p) => p.id)) };
  }

  /** Rechenweg passend zum gespeicherten LV, auch wenn Angaben inzwischen geändert wurden. */
  nachweis(id: number, position: string): Nachweis[] {
    const g = this.stand(id).lv?.grundlage;
    return g ? berechne(this.mitWerten(g.werte, g.tiefenstufen), g.antworten, g.haltungen).bedarf.find((b) => b.id === position)?.nachweis ?? [] : [];
  }

  /** Rechenwege aller Positionen, Schlüssel ist die Position. */
  protected nachweise(id: number): Map<string, Nachweis[]> {
    const g = this.stand(id).lv?.grundlage;
    return new Map(g ? berechne(this.mitWerten(g.werte, g.tiefenstufen), g.antworten, g.haltungen).bedarf.map((b) => [b.id, b.nachweis]) : []);
  }

  protected aenderePosition(id: number, position: string, f: (p: LvPosition) => LvPosition | null): ProjektDetail {
    const lv = this.stand(id).lv;
    if (!lv) throw new Datenfehler('Das LV ist nicht mehr vorhanden.');
    return this.speichereStand(id, { lv: { ...lv, titel: lv.titel.map((t) => ({ ...t, positionen: t.positionen.flatMap((p) => { if (p.id !== position) return [p]; const n = f(p); return n ? [n] : []; }) })) } });
  }
  /** Wählt eine andere Quellposition. Die bisherige wird zur Alternative. */
  waehleQuelle(id: number, position: string, quelle: number): ProjektDetail {
    const g = this.stand(id).lv?.grundlage;
    const b = g && berechne(this.mitWerten(g.werte, g.tiefenstufen), g.antworten, g.haltungen).bedarf.find((x) => x.id === position);
    return this.aenderePosition(id, position, (p) => {
      const q = this.ausQuelle(quelle, p.menge), w = p.alternativen.find((a) => a.id === quelle);
      if (!q) throw new Datenfehler('Die Quellposition ist nicht mehr vorhanden.');
      const h = p.herkunft, zurueck: Alternative[] = h ? [{ id: h.id, name: p.kurztext, lv: h.lv, oz: h.oz, preisstand: h.preisstand, ep: h.ep, hinweis: 'zuvor gewählt' }] : [];
      const mengenhinweise = p.hinweise.filter((x) => x.startsWith('Menge fehlt'));
      return this.schliessePreisluecke({
        ...p, ...q, preisAnnahme: false, textGeprueft: false, kiText: false, hinweise: [...mengenhinweise, ...(w?.hinweis && w.hinweis !== 'zuvor gewählt' ? [`Abweichung: ${w.hinweis}.`] : []), ...q.hinweise], grund: `${p.grund.split('. ')[0]!.replace(/\.$/, '')}. Quellposition von Hand gewählt.`,
        hand: [...new Set([...p.hand.filter((x) => x !== 'text' && x !== 'ep'), 'quelle' as const])], alternativen: [...p.alternativen.filter((a) => a.id !== quelle), ...zurueck].slice(-3),
      }, b, this.preisstufen());
    });
  }
  /** Fügt eine Quellposition oder (quelle = null) eine leere eigene Position an das Ende eines Titels an. */
  ergaenze(id: number, titel: string, quelle: number | null): ProjektDetail {
    const lv = this.stand(id).lv;
    if (!lv?.titel.some((t) => t.id === titel)) throw new Datenfehler('Der Titel ist nicht mehr vorhanden.');
    const q = quelle === null ? null : this.ausQuelle(quelle, null);
    if (quelle !== null && !q) throw new Datenfehler('Die Quellposition ist nicht mehr vorhanden.');
    const p: LvPosition = {
      id: `hand-${crypto.randomUUID()}`, leistung: null, kurztext: '', langtext: '', menge: null, einheit: 'St', ep: null, neu: true, textGeprueft: false,
      hand: [], herkunft: null, alternativen: [], grund: 'Von Hand ergänzt.', preisgrund: 'Kein Preis vorhanden.', hinweise: [], ...(q ?? {}),
    };
    const neu = this.schliessePreisluecke(p, undefined, []);
    return this.speichereStand(id, { lv: { ...lv, titel: lv.titel.map((t) => (t.id === titel ? { ...t, positionen: [...t.positionen, neu] } : t)) } });
  }
}
