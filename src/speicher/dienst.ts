import type { Database, Sqlite3Static, SqlValue } from '@sqlite.org/sqlite-wasm';
import { diagnosebericht } from '../kern/gaeb/diagnose.ts';
import { importiereGaeb } from '../kern/gaeb/importer.ts';
import { entpackeSchemata, pruefeGegenSchema, type SchemaDatei, type SchemaErgebnis } from '../kern/gaeb/schema.ts';
import { pruefeSummen, summiere } from '../kern/gaeb/summen.ts';
import { brauchtTexte, verknuepfe } from '../kern/gaeb/verknuepfung.ts';
import { type Bieterangabe, flach, type Gliederung, ImportFehler, type LvDokument, type Meldung, type Positionsart } from '../kern/typen.ts';
import { alsText } from '../kern/zahl.ts';
import { baueDokument, type ErkanntesLv } from '../kern/pdf/erkennung.ts';
import { Datenfehler } from './fehler.ts';
import { MIGRATIONEN } from './migrationen.ts';
import { entschluessele, verschluessele } from './sicherung.ts';

type Bytes = Uint8Array<ArrayBuffer>;
export type Preisart = 'angebot' | 'auftrag' | 'schaetzung' | 'ohne';

export interface Metadaten {
  projekt: string; ort: string; massnahmenart: string; bezeichnung: string;
  /** JJJJ-MM oder leer (unbekannt) */
  preisstand: string;
  vergabeart: string; preisart: Preisart; bieter: string;
}
export interface LvZeile extends Metadaten {
  id: number; basisLvId: number | null; dateiname: string; phase: string; version: string;
  summeAngegeben: string | null; summeGerechnet: string; anzahl: number; importiertAm: string;
  fehler: number; warnungen: number;
}
export interface PosZeile {
  id: number; oz: string; kurztext: string; langtext: string; menge: string | null; einheit: string;
  ep: string | null; gp: string | null; art: Positionsart; pauschal: boolean; inSumme: boolean; bieterangaben: Bieterangabe[]; seite: number | null;
}
export interface GlZeile { id: number; oz: string; bezeichnung: string; istLos: boolean; hinweise: string[]; summe: string | null; unter: GlZeile[]; positionen: PosZeile[] }
export interface LvDetail { lv: LvZeile; vorbemerkungen: string[]; gliederung: GlZeile[]; meldungen: Meldung[] }
export interface Importvorschau {
  phase: string; version: string; anzahl: number; summeAngegeben: string | null; summeGerechnet: string;
  meldungen: Meldung[]; vorschlag: Metadaten;
  /** Bereits vorhandenes LV: „datei“ sperrt den Import, „inhalt“ ist nur eine Warnung. */
  doppelt: { art: 'datei' | 'inhalt'; bezeichnung: string } | null;
  brauchtTexte: boolean;
  x83: { id: number; bezeichnung: string; treffer: number }[];
  verknuepftMit: number | null;
}
export interface Entwurf { dateiname: string; bytes: Bytes; erkannt: ErkanntesLv; ersetzt: number | null }
export interface Status { dauerhaft: boolean; anzahlLvs: number; letzteSicherung: string | null; ungesichert: boolean }

/** Umgebung des Speichers: im Browser die dauerhafte Ablage, in Tests der Arbeitsspeicher. */
export interface Ablage {
  dauerhaft: boolean;
  oeffne(): Database;
  /** Ersetzt den gesamten Datenbestand. Die Datenbank ist dabei geschlossen. */
  ersetze(inhalt: Bytes): Promise<void> | void;
  sichereKopie?(name: string, inhalt: Bytes): Promise<void> | void;
}

const sha256 = async (b: Bytes): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) => x.toString(16).padStart(2, '0')).join('');

async function inhaltHash(d: LvDokument): Promise<string> {
  const kern = [d.phase, ...[...flach(d.gliederung)].map(({ position: p }) =>
    [p.oz, p.kurztext, p.langtext, alsText(p.menge), p.einheit, alsText(p.ep), alsText(p.gp), p.art])];
  return sha256(new TextEncoder().encode(JSON.stringify(kern)));
}

export class Dienst {
  protected db!: Database;
  protected readonly sqlite3: Sqlite3Static;
  private readonly ablage: Ablage;
  constructor(sqlite3: Sqlite3Static, ablage: Ablage) { this.sqlite3 = sqlite3; this.ablage = ablage; }

  async starte(): Promise<void> {
    this.db = this.ablage.oeffne();
    const ist = Number(this.db.selectValue('PRAGMA user_version'));
    if (ist > MIGRATIONEN.length) throw new Datenfehler('Die Daten stammen aus einer neueren Version der App. Bitte laden Sie die App neu, um sie zu aktualisieren.');
    if (ist > 0 && ist < MIGRATIONEN.length) await this.ablage.sichereKopie?.(`vor-version-${MIGRATIONEN.length}`, this.exportiere());
    for (let v = ist; v < MIGRATIONEN.length; v++)
      this.db.transaction(() => { this.db.exec(MIGRATIONEN[v]!); this.db.exec(`PRAGMA user_version = ${v + 1}`); });
    this.db.exec('PRAGMA foreign_keys = ON');
  }

  protected alle<T = Record<string, SqlValue>>(sql: string, bind: SqlValue[] = []): T[] {
    return this.db.exec({ sql, bind: bind.length ? bind : undefined, rowMode: 'object', returnValue: 'resultRows' }) as unknown as T[];
  }
  protected fuege(sql: string, bind: SqlValue[]): number {
    this.db.exec({ sql, bind });
    return Number(this.sqlite3.capi.sqlite3_last_insert_rowid(this.db));
  }
  protected setze(schluessel: string, wert: string): void {
    this.db.exec({ sql: 'INSERT INTO einstellung VALUES (?, ?) ON CONFLICT DO UPDATE SET wert = excluded.wert', bind: [schluessel, wert] });
  }
  protected lese(schluessel: string): string | null {
    return (this.db.selectValue('SELECT wert FROM einstellung WHERE schluessel = ?', [schluessel]) as string | undefined) ?? null;
  }
  protected geaendert(): void { this.setze('ungesichert', '1'); }

  status(): Status {
    return {
      dauerhaft: this.ablage.dauerhaft, anzahlLvs: Number(this.db.selectValue('SELECT count(*) FROM quell_lv')),
      letzteSicherung: this.lese('letzte_sicherung'), ungesichert: this.lese('ungesichert') === '1',
    };
  }

  projekte(): { name: string; ort: string; massnahmenart: string }[] {
    return this.alle('SELECT name, ort, massnahmenart FROM quell_projekt ORDER BY name');
  }

  private originaldatei(id: number): { dateiname: string; bytes: Bytes } {
    const z = this.alle<{ dateiname: string; inhalt: Bytes }>('SELECT dateiname, inhalt FROM quell_lv JOIN quell_datei ON lv_id = id WHERE id = ?', [id])[0];
    if (!z) throw new Datenfehler('Das LV ist nicht mehr vorhanden.');
    return { dateiname: z.dateiname, bytes: z.inhalt };
  }

  /** Liest, verknüpft auf Wunsch und prüft. Speichert nichts. */
  private lies(dateiname: string, bytes: Bytes, basisId: number | null): { roh: LvDokument; dok: LvDokument; meldungen: Meldung[] } {
    const roh = importiereGaeb(dateiname, bytes);
    if (basisId === null) return { roh, dok: roh, meldungen: [...roh.meldungen, ...pruefeSummen(roh)] };
    const basis = this.originaldatei(basisId);
    const v = verknuepfe(roh, importiereGaeb(basis.dateiname, basis.bytes));
    return { roh, dok: v.dokument, meldungen: [...roh.meldungen, ...v.meldungen, ...pruefeSummen(v.dokument, true)] };
  }

  async pruefeImport(dateiname: string, bytes: Bytes, basisId: number | null): Promise<Importvorschau> {
    const { roh, dok, meldungen } = this.lies(dateiname, bytes, basisId);
    const gleich = (spalte: string, hash: string) =>
      this.db.selectValue(`SELECT bezeichnung FROM quell_lv WHERE ${spalte} = ?`, [hash]) as string | undefined;
    const d = gleich('datei_hash', await sha256(bytes)), i = d ?? gleich('inhalt_hash', await inhaltHash(roh));
    const braucht = brauchtTexte(roh);
    const ozen = new Set([...flach(roh.gliederung)].map((f) => f.position.oz));
    const x83 = !braucht ? [] : this.alle<{ id: number; bezeichnung: string }>("SELECT id, bezeichnung FROM quell_lv WHERE phase = '83' ORDER BY id DESC")
      .map((z) => ({ ...z, treffer: this.alle<{ oz: string }>('SELECT oz FROM quell_position WHERE lv_id = ?', [z.id]).filter((p) => ozen.has(p.oz)).length }))
      .sort((a, b) => b.treffer - a.treffer);
    const { gerechnet } = summiere(dok.gliederung);
    return {
      phase: roh.phase, version: roh.version, anzahl: ozen.size,
      summeAngegeben: alsText(roh.summe), summeGerechnet: gerechnet.toFixed(2), meldungen,
      vorschlag: {
        projekt: dok.projektname, ort: dok.ort, massnahmenart: '',
        bezeichnung: [dok.lvBezeichnung || dok.projektname || dateiname, roh.bieter].filter(Boolean).join(' – '),
        preisstand: /^\d{4}-\d{2}/.test(roh.datum) ? roh.datum.slice(0, 7) : '', vergabeart: '',
        preisart: roh.phase === '84' ? 'angebot' : roh.phase === '86' ? 'auftrag' : 'ohne', bieter: roh.bieter,
      },
      doppelt: d ? { art: 'datei', bezeichnung: d } : i ? { art: 'inhalt', bezeichnung: i } : null,
      brauchtTexte: braucht, x83, verknuepftMit: basisId,
    };
  }

  async speichere(dateiname: string, bytes: Bytes, m: Metadaten, basisId: number | null): Promise<number> {
    this.pruefeMetadaten(m);
    const { roh, dok, meldungen } = this.lies(dateiname, bytes, basisId);
    return this.legeAn(dateiname, bytes, m, basisId, dok, await inhaltHash(roh), meldungen, null);
  }

  private async legeAn(dateiname: string, bytes: Bytes, m: Metadaten, basisId: number | null, dok: LvDokument, hash: string, meldungen: Meldung[], erkannt: ErkanntesLv | null): Promise<number> {
    const dateiHash = await sha256(bytes);
    const vorhanden = this.db.selectValue('SELECT bezeichnung FROM quell_lv WHERE datei_hash = ?', [dateiHash]);
    if (vorhanden) throw new Datenfehler(`Diese Datei wurde bereits importiert: „${vorhanden}“.`);

    return this.db.transaction(() => {
      const projekt = this.projektId(m);
      const lv = this.fuege(
        `INSERT INTO quell_lv (projekt_id, basis_lv_id, dateiname, phase, version, bezeichnung, preisstand, vergabeart, preisart, bieter,
           vorbemerkungen, summe_angegeben, summe_gerechnet, anzahl, importiert_am, datei_hash, inhalt_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [projekt, basisId, dateiname, dok.phase, dok.version, m.bezeichnung.trim(), m.preisstand || null, m.vergabeart, m.preisart, m.bieter.trim(),
          JSON.stringify(dok.vorbemerkungen), alsText(dok.summe), summiere(dok.gliederung).gerechnet.toFixed(2),
          [...flach(dok.gliederung)].length, new Date().toISOString(), dateiHash, hash]);
      this.fuege('INSERT INTO quell_datei (lv_id, inhalt, erkannt) VALUES (?, ?, ?)', [lv, bytes, erkannt && JSON.stringify(erkannt)]);
      this.schreibeInhalt(lv, dok.gliederung, meldungen);
      this.geaendert();
      return lv;
    });
  }

  /** Prüft vor dem Speichern eines PDF auf bereits vorhandene LVs. */
  async pruefePdf(bytes: Bytes, summe: string, anzahl: number, ersetzt: number | null): Promise<Importvorschau['doppelt']> {
    const d = this.alle<{ bezeichnung: string }>('SELECT bezeichnung FROM quell_lv WHERE datei_hash = ? AND id IS NOT ?', [await sha256(bytes), ersetzt])[0];
    if (d) return { art: 'datei', bezeichnung: d.bezeichnung };
    // Dasselbe LV könnte schon als GAEB-Datei vorliegen: gleiche Summe und gleiche Anzahl.
    const i = Number(summe) === 0 ? undefined
      : this.alle<{ bezeichnung: string }>('SELECT bezeichnung FROM quell_lv WHERE summe_gerechnet = ? AND anzahl = ? AND id IS NOT ?', [summe, anzahl, ersetzt])[0];
    return i ? { art: 'inhalt', bezeichnung: i.bezeichnung } : null;
  }

  /** Speichert ein geprüftes PDF-LV oder ersetzt den Inhalt eines vorhandenen. */
  async speicherePdf(dateiname: string, bytes: Bytes, m: Metadaten, erkannt: ErkanntesLv, ersetzt: number | null): Promise<number> {
    this.pruefeMetadaten(m);
    const dok = baueDokument(erkannt);
    const meldungen = [...dok.meldungen, ...pruefeSummen(dok)];
    const hash = await inhaltHash(dok);
    let id = ersetzt;
    if (id === null) id = await this.legeAn(dateiname, bytes, m, null, dok, hash, meldungen, erkannt);
    else {
      const lv = id;
      this.db.transaction(() => {
        this.leere(lv);
        this.db.exec({
          sql: 'UPDATE quell_lv SET summe_angegeben = ?, summe_gerechnet = ?, anzahl = ?, vorbemerkungen = ?, inhalt_hash = ? WHERE id = ?',
          bind: [alsText(dok.summe), summiere(dok.gliederung).gerechnet.toFixed(2), erkannt.positionen.length, JSON.stringify(dok.vorbemerkungen), hash, lv],
        });
        this.db.exec({ sql: 'UPDATE quell_datei SET erkannt = ? WHERE lv_id = ?', bind: [JSON.stringify(erkannt), lv] });
        this.schreibeInhalt(lv, dok.gliederung, meldungen);
      });
      this.aendereMetadaten(lv, m);
    }
    this.loescheEntwurf();
    return id;
  }

  entwurf(): Entwurf | null {
    const z = this.alle<{ dateiname: string; inhalt: Bytes; erkannt: string; ersetzt_lv_id: number | null }>('SELECT * FROM pdf_entwurf')[0];
    return z ? { dateiname: z.dateiname, bytes: z.inhalt, erkannt: JSON.parse(z.erkannt), ersetzt: z.ersetzt_lv_id } : null;
  }
  beginneEntwurf(dateiname: string, bytes: Bytes, erkannt: ErkanntesLv): void {
    this.db.exec({ sql: 'INSERT OR REPLACE INTO pdf_entwurf VALUES (1, ?, ?, ?, NULL)', bind: [dateiname, bytes, JSON.stringify(erkannt)] });
  }
  aktualisiereEntwurf(erkannt: ErkanntesLv): void {
    this.db.exec({ sql: 'UPDATE pdf_entwurf SET erkannt = ?', bind: [JSON.stringify(erkannt)] });
  }
  /** Öffnet ein gespeichertes PDF-LV erneut zur Korrektur. */
  entwurfAusLv(id: number): void {
    this.db.exec({ sql: 'INSERT OR REPLACE INTO pdf_entwurf SELECT 1, dateiname, inhalt, erkannt, id FROM quell_lv JOIN quell_datei ON lv_id = id WHERE id = ? AND erkannt IS NOT NULL', bind: [id] });
  }
  loescheEntwurf(): void { this.db.exec('DELETE FROM pdf_entwurf'); }

  protected leere(lv: number): void {
    this.db.exec({ sql: 'DELETE FROM quell_gliederung WHERE lv_id = ?', bind: [lv] });
    this.db.exec({ sql: 'DELETE FROM import_meldung WHERE lv_id = ?', bind: [lv] });
  }

  protected schreibeInhalt(lv: number, gl: Gliederung[], meldungen: Meldung[]): void {
    const pos = this.db.prepare(`INSERT INTO quell_position (lv_id, gliederung_id, reihenfolge, oz, kurztext, langtext, menge, einheit, ep, gp, art,
      pauschal, in_summe, grundgruppe, nachlass_prozent, bieterangaben, seite) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const mel = this.db.prepare('INSERT INTO import_meldung (lv_id, schwere, code, text, oz, zeile) VALUES (?,?,?,?,?,?)');
    try {
      const geh = (liste: Gliederung[], eltern: number | null): void => liste.forEach((g, i) => {
        const id = this.fuege('INSERT INTO quell_gliederung (lv_id, eltern_id, reihenfolge, oz, bezeichnung, ist_los, hinweise, summe) VALUES (?,?,?,?,?,?,?,?)',
          [lv, eltern, i, g.oz, g.bezeichnung, g.istLos ? 1 : 0, JSON.stringify(g.hinweise), alsText(g.summe)]);
        g.positionen.forEach((p, j) => {
          pos.bind([lv, id, j, p.oz, p.kurztext, p.langtext, alsText(p.menge), p.einheit, alsText(p.ep), alsText(p.gp), p.art,
            p.pauschal ? 1 : 0, p.inSumme ? 1 : 0, p.grundgruppe, alsText(p.nachlassProzent), JSON.stringify(p.bieterangaben), p.seite ?? null]).stepReset();
        });
        geh(g.untergliederung, id);
      });
      geh(gl, null);
      for (const m of meldungen) mel.bind([lv, m.schwere, m.code, m.text, m.oz ?? null, m.zeile ?? null]).stepReset();
    } finally {
      pos.finalize();
      mel.finalize();
    }
  }

  listeLvs(id?: number): LvZeile[] {
    return this.alle<LvZeile>(`
      SELECT l.id, l.basis_lv_id AS basisLvId, l.dateiname, l.phase, l.version, l.bezeichnung, coalesce(l.preisstand, '') AS preisstand,
        l.vergabeart, l.preisart, l.bieter, l.summe_angegeben AS summeAngegeben, l.summe_gerechnet AS summeGerechnet, l.anzahl,
        l.importiert_am AS importiertAm, p.name AS projekt, p.ort, p.massnahmenart,
        (SELECT count(*) FROM import_meldung m WHERE m.lv_id = l.id AND schwere = 'fehler') AS fehler,
        (SELECT count(*) FROM import_meldung m WHERE m.lv_id = l.id AND schwere = 'warnung') AS warnungen
      FROM quell_lv l JOIN quell_projekt p ON p.id = l.projekt_id ${id === undefined ? '' : 'WHERE l.id = ?'} ORDER BY l.id DESC`, id === undefined ? [] : [id]);
  }

  lvDetail(id: number): LvDetail {
    const lv = this.listeLvs(id)[0];
    if (!lv) throw new Datenfehler('Das LV ist nicht mehr vorhanden.');
    const knoten = new Map<number, GlZeile>();
    const wurzel: GlZeile[] = [];
    for (const g of this.alle<{ id: number; eltern_id: number | null; oz: string; bezeichnung: string; ist_los: number; hinweise: string; summe: string | null }>(
      'SELECT * FROM quell_gliederung WHERE lv_id = ? ORDER BY id', [id])) {
      const z: GlZeile = { id: g.id, oz: g.oz, bezeichnung: g.bezeichnung, istLos: !!g.ist_los, hinweise: JSON.parse(g.hinweise), summe: g.summe, unter: [], positionen: [] };
      knoten.set(g.id, z);
      (g.eltern_id === null ? wurzel : knoten.get(g.eltern_id)!.unter).push(z);
    }
    for (const p of this.alle<Record<string, never>>('SELECT * FROM quell_position WHERE lv_id = ? ORDER BY gliederung_id, reihenfolge', [id]))
      knoten.get(p.gliederung_id!)!.positionen.push({ ...(p as unknown as PosZeile), pauschal: !!p.pauschal, inSumme: !!p.in_summe, bieterangaben: JSON.parse(p.bieterangaben!) });
    return {
      lv, gliederung: wurzel,
      vorbemerkungen: JSON.parse(this.db.selectValue('SELECT vorbemerkungen FROM quell_lv WHERE id = ?', [id]) as string),
      meldungen: this.alle<Meldung>(`SELECT schwere, code, text, oz, zeile FROM import_meldung WHERE lv_id = ? ORDER BY id`, [id]),
    };
  }

  private pruefeMetadaten(m: Metadaten): void {
    if (!m.projekt.trim()) throw new Datenfehler('Bitte geben Sie einen Projektnamen an.');
    if (!m.bezeichnung.trim()) throw new Datenfehler('Bitte geben Sie eine Bezeichnung für das LV an.');
    if (!['angebot', 'auftrag', 'schaetzung', 'ohne'].includes(m.preisart)) throw new Datenfehler('Bitte wählen Sie die Preisart: Angebot, Auftrag oder eigene Schätzung.');
    if (m.preisstand && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.preisstand)) throw new Datenfehler('Der Preisstand ist ungültig. Bitte Monat und Jahr angeben.');
  }
  private projektId(m: Metadaten): number {
    this.db.exec({
      sql: `INSERT INTO quell_projekt (name, ort, massnahmenart) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET
            ort = iif(excluded.ort <> '', excluded.ort, ort), massnahmenart = iif(excluded.massnahmenart <> '', excluded.massnahmenart, massnahmenart)`,
      bind: [m.projekt.trim(), m.ort.trim(), m.massnahmenart],
    });
    return this.db.selectValue('SELECT id FROM quell_projekt WHERE name = ?', [m.projekt.trim()]) as number;
  }

  aendereMetadaten(id: number, m: Metadaten): void {
    this.pruefeMetadaten(m);
    this.db.transaction(() => {
      this.db.exec({
        sql: 'UPDATE quell_lv SET projekt_id = ?, bezeichnung = ?, preisstand = ?, vergabeart = ?, preisart = ?, bieter = ? WHERE id = ?',
        bind: [this.projektId(m), m.bezeichnung.trim(), m.preisstand || null, m.vergabeart, m.preisart, m.bieter.trim(), id],
      });
      this.db.exec('DELETE FROM quell_projekt WHERE id NOT IN (SELECT projekt_id FROM quell_lv)');
      this.geaendert();
    });
  }

  /** Verknüpft ein bereits gespeichertes Angebot nachträglich; Grundlage sind beide Originaldateien. */
  verknuepfeNachtraeglich(id: number, basisId: number): void {
    const { dateiname, bytes } = this.originaldatei(id);
    const { dok, meldungen } = this.lies(dateiname, bytes, basisId);
    this.db.transaction(() => {
      this.leere(id);
      this.db.exec({
        sql: 'UPDATE quell_lv SET basis_lv_id = ?, summe_gerechnet = ?, vorbemerkungen = ? WHERE id = ?',
        bind: [basisId, summiere(dok.gliederung).gerechnet.toFixed(2), JSON.stringify(dok.vorbemerkungen), id],
      });
      this.schreibeInhalt(id, dok.gliederung, meldungen);
      this.geaendert();
    });
  }

  loesche(id: number): void {
    this.db.transaction(() => {
      this.db.exec({ sql: 'DELETE FROM quell_lv WHERE id = ?', bind: [id] });
      this.db.exec('DELETE FROM quell_projekt WHERE id NOT IN (SELECT projekt_id FROM quell_lv)');
      this.geaendert();
    });
  }

  diagnose(dateiname: string, bytes: Bytes): string {
    try {
      return diagnosebericht(dateiname, bytes, this.lies(dateiname, bytes, null).meldungen);
    } catch (e) {
      return diagnosebericht(dateiname, bytes, [], e instanceof ImportFehler ? e : new ImportFehler('unerwartet', ''));
    }
  }
  diagnoseLv(id: number): string {
    const { dateiname, bytes } = this.originaldatei(id);
    return diagnosebericht(dateiname, bytes, this.lvDetail(id).meldungen);
  }

  schemata(): string[] { return this.alle<{ name: string }>('SELECT name FROM schema_datei ORDER BY name').map((z) => z.name); }
  speichereSchemata(auswahl: SchemaDatei[]): void {
    let dateien: SchemaDatei[];
    try { dateien = entpackeSchemata(auswahl); } catch { throw new Datenfehler('Das ZIP-Archiv lässt sich nicht öffnen.'); }
    if (!dateien.length) throw new Datenfehler('Im ZIP-Archiv ist keine Schemadatei (.xsd).');
    const fremd = dateien.find((d) => !/\.xsd$/i.test(d.name));
    if (fremd) throw new Datenfehler(`„${fremd.name}“ ist keine Schemadatei (.xsd oder .zip).`);
    this.db.transaction(() => {
      for (const d of dateien) this.db.exec({ sql: 'INSERT INTO schema_datei VALUES (?, ?) ON CONFLICT DO UPDATE SET inhalt = excluded.inhalt', bind: [d.name, d.inhalt] });
      this.geaendert();
    });
  }
  loescheSchemata(): void { this.db.exec('DELETE FROM schema_datei'); this.geaendert(); }
  pruefeSchema(id: number): SchemaErgebnis {
    const { bytes } = this.originaldatei(id), lv = this.listeLvs(id)[0]!;
    return pruefeGegenSchema(bytes, lv.phase, lv.version, this.alle<{ name: string; inhalt: Bytes }>('SELECT * FROM schema_datei'));
  }

  private exportiere(): Bytes { return this.sqlite3.capi.sqlite3_js_db_export(this.db) as Bytes; }

  /** Erzeugt die Sicherung. Als „gesichert“ gilt sie erst nach bestaetigeSicherung(). */
  async sichere(passwort: string): Promise<Bytes> { return verschluessele(this.exportiere(), passwort); }
  bestaetigeSicherung(): void {
    this.setze('letzte_sicherung', new Date().toISOString());
    this.setze('ungesichert', '0');
  }

  async stelleWiederHer(datei: Bytes, passwort: string): Promise<void> {
    const neu = await entschluessele(datei, passwort);
    this.pruefeDatenbank(neu);
    const alt = this.exportiere();
    this.db.close();
    try {
      await this.ablage.ersetze(neu);
      await this.starte();
      this.bestaetigeSicherung();
    } catch (e) {
      if (this.db.isOpen()) this.db.close();
      await this.ablage.ersetze(alt);
      await this.starte();
      throw e;
    }
  }

  private pruefeDatenbank(inhalt: Bytes): void {
    const probe = new this.sqlite3.oo1.DB(':memory:');
    try {
      lade(this.sqlite3, probe, inhalt);
      const version = Number(probe.selectValue('PRAGMA user_version'));
      if (version > MIGRATIONEN.length) throw new Datenfehler('Die Sicherung stammt aus einer neueren Version der App. Bitte aktualisieren Sie zuerst die App.');
      if (version < 1 || probe.selectValue('PRAGMA integrity_check') !== 'ok') throw new Datenfehler('Die Sicherung enthält keine gültige Datenbank.');
    } catch (e) {
      throw e instanceof Datenfehler ? e : new Datenfehler('Die Sicherung enthält keine gültige Datenbank.');
    } finally {
      probe.close();
    }
  }
}

/** Lädt ein Datenbankabbild in eine offene Datenbank im Arbeitsspeicher. */
export function lade(sqlite3: Sqlite3Static, db: Database, inhalt: Bytes): void {
  const { capi, wasm } = sqlite3;
  const zeiger = wasm.allocFromTypedArray(inhalt);
  const rc = capi.sqlite3_deserialize(db, 'main', zeiger, inhalt.length, inhalt.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE);
  db.checkRc(rc);
}

export function speicherAblage(sqlite3: Sqlite3Static): Ablage {
  let inhalt: Bytes | null = null;
  return {
    dauerhaft: false,
    oeffne() {
      const db = new sqlite3.oo1.DB(':memory:');
      if (inhalt) lade(sqlite3, db, inhalt);
      return db;
    },
    ersetze(neu) { inhalt = neu; },
  };
}
