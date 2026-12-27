import pruefungText from '../../regeln/pruefung.yaml?raw';
import { type AusschreibungsLv, baueAusschreibung, dateiname } from '../kern/ausgabe/modell.ts';
import { schreibeExcel } from '../kern/ausgabe/excel.ts';
import { type Befund, type Fremdnamen, pruefeAusgabe } from '../kern/ausgabe/pruefung.ts';
import { lesePruefregeln } from '../kern/ausgabe/pruefregeln.ts';
import { GAEB_VERSION, pruefeRuecklesen, schreibeX83 } from '../kern/ausgabe/x83.ts';
import { pruefeGegenSchema, type SchemaDatei, type SchemaErgebnis } from '../kern/gaeb/schema.ts';
import type { Bieterangabe } from '../kern/typen.ts';
import { Datenfehler } from './fehler.ts';
import { ProjektDienst } from './projekt.ts';

/** Eigene Listen des Nutzers. Alle liegen nur auf dem Gerät und in der Sicherung. */
export interface Pruefeinstellungen { produkte: string[]; /** Begriffe, die vor dem Kopieren zusätzlich ersetzt werden */ begriffe: string[]; normen: Record<string, 'frei' | 'veraltet'> }
type Bytes = Uint8Array<ArrayBuffer>;
export interface X83Ergebnis { name: string; bytes: Bytes; positionen: number; schema: SchemaErgebnis }

const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Erweitert den Datendienst um die Ausgabe. Preise verlassen ihn nur über excel(). */
export class AusgabeDienst extends ProjektDienst {
  protected readonly pruefregeln = lesePruefregeln(pruefungText, this.fragen());

  pruefeinstellungen(): Pruefeinstellungen { return { produkte: [], begriffe: [], normen: {}, ...JSON.parse(this.lese('pruefung') ?? '{}') as Partial<Pruefeinstellungen> }; }
  aenderePruefeinstellungen(e: Partial<Omit<Pruefeinstellungen, 'normen'>>): void {
    const sauber = (l: string[]) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];
    const alt = this.pruefeinstellungen();
    this.setze('pruefung', JSON.stringify({ ...alt, ...(e.produkte && { produkte: sauber(e.produkte) }), ...(e.begriffe && { begriffe: sauber(e.begriffe) }) }));
    this.geaendert();
  }
  /** null = wieder fachlich zu prüfen */
  setzeNorm(norm: string, status: 'frei' | 'veraltet' | null): void {
    const alt = this.pruefeinstellungen(), { [norm]: _, ...rest } = alt.normen;
    this.setze('pruefung', JSON.stringify({ ...alt, normen: status ? { ...rest, [norm]: status } : rest }));
    this.geaendert();
  }
  /** Eigene Liste und Fabrikate, die Bieter in den Quell-LVs eingetragen haben */
  protected produktnamen(): string[] {
    const angaben = this.alle<{ b: string }>("SELECT DISTINCT bieterangaben AS b FROM quell_position WHERE bieterangaben <> '[]'").flatMap((z) => JSON.parse(z.b) as Bieterangabe[]);
    return [...this.pruefeinstellungen().produkte, ...angaben.filter((x) => /Fabrikat|Hersteller|Produkt|Erzeugnis|Typ/i.test(`${x.vortext} ${x.nachtext}`) && /\p{L}{3}/u.test(x.antwort)).map((x) => x.antwort.trim())];
  }
  protected fremdnamen(): Fremdnamen {
    const liste = (sql: string) => this.alle<{ x: string }>(sql).map((z) => z.x).filter((x) => x.trim());
    return { bieter: liste('SELECT DISTINCT bieter AS x FROM quell_lv'), projekte: liste('SELECT name AS x FROM quell_projekt UNION SELECT bezeichnung FROM quell_lv'), orte: liste('SELECT DISTINCT ort AS x FROM quell_projekt') };
  }
  private baueAusgabe(id: number): { lv: AusschreibungsLv; befunde: Befund[] } {
    const p = this.projekt(id), lv = baueAusschreibung(p.name, p.stand, heute());
    const art = new Map(this.alle<{ id: number; art: string }>("SELECT id, art FROM quell_position WHERE art <> 'normal'").map((z) => [z.id, z.art]));
    const quellart = new Map(p.stand.lv?.titel.flatMap((t) => t.positionen).flatMap((x) => { const a = x.herkunft && art.get(x.herkunft.id); return a ? [[x.id, a] as const] : []; }));
    return { lv, befunde: pruefeAusgabe(p.stand, lv, this.fremdnamen(), p.veraltet, { regeln: this.pruefregeln, produkte: this.produktnamen(), quellart, ...this.abgleich(p.stand), normen: this.pruefeinstellungen().normen }) };
  }
  pruefeAusgabe(id: number): Befund[] { return this.baueAusgabe(id).befunde; }

  /** Datenstand für Word und PDF, ohne Preise und Herkunft. */
  ausschreibung(id: number): { name: string; lv: AusschreibungsLv } {
    const { lv, befunde } = this.baueAusgabe(id), sperre = befunde.find((b) => b.art === 'sperre');
    if (sperre) throw new Datenfehler(`Die Ausschreibung kann noch nicht ausgegeben werden: ${sperre.text}.`);
    return { name: `LV_${dateiname(lv.bezeichnung)}`, lv };
  }
  x83(id: number): X83Ergebnis {
    const { name, lv } = this.ausschreibung(id), bytes = schreibeX83(lv), abweichung = pruefeRuecklesen(lv, bytes);
    if (abweichung.length) throw new Datenfehler(`Die Datei wurde nicht ausgegeben. Beim Zurücklesen weichen ab: ${abweichung.slice(0, 5).join(', ')}${abweichung.length > 5 ? ` und ${abweichung.length - 5} weitere` : ''}.`);
    return { name: `${name}.X83`, bytes, positionen: lv.lose.reduce((n, l) => n + l.titel.reduce((m, t) => m + t.positionen.length, 0), 0), schema: pruefeGegenSchema(bytes, '83', GAEB_VERSION, this.alle<SchemaDatei>('SELECT * FROM schema_datei')) };
  }
  excel(id: number): { name: string; bytes: Bytes } {
    const p = this.projekt(id);
    if (!p.stand.lv) throw new Datenfehler('Es ist noch kein LV vorhanden.');
    return { name: `INTERN_LV_${dateiname(p.name)}.xlsx`, bytes: schreibeExcel(p.name, p.stand, this.nachweise(id), heute(), this.baueAusgabe(id).befunde) };
  }

  /** Quell-LVs mit Vorbemerkungen, zum Übernehmen. */
  vorbemerkungen(): { id: number; name: string; text: string }[] {
    return this.alle<{ id: number; name: string; v: string }>("SELECT id, bezeichnung AS name, vorbemerkungen AS v FROM quell_lv WHERE vorbemerkungen <> '[]' ORDER BY bezeichnung").map(({ id, name, v }) => ({ id, name, text: (JSON.parse(v) as string[]).join('\n\n') }));
  }
}
