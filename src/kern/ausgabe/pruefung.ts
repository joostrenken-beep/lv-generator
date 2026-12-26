import type { Stand } from '../lv/stand.ts';
import { Dez } from '../zahl.ts';
import { allePositionen, alleTitel, type AusschreibungsLv, mitOz, namenszeilen } from './modell.ts';

/** sperre: verhindert X83, Word und PDF · warnung: bitte prüfen */
export interface Befund { art: 'sperre' | 'warnung'; text: string; oz: string[] }
/** Namen aus den eingelesenen LVs, die nicht in eine Ausschreibung gehören */
export interface Fremdnamen { bieter: string[]; projekte: string[]; orte: string[] }

const RECHTSFORM = /[\s,]+(gmbh\s*&\s*co\.?\s*kg|gmbh|mbh|ag|kg|ohg|gbr|ug|se|e\.\s?k\.|e\.\s?g\.|eg)(?=\s|,|$)/gi;
const BETRAG = /\d[\d.]*(?:,\d{1,2})?\s*(?:€|EUR(?![\p{L}])|Euro(?![\p{L}]))|(?:€|EUR)\s*\d/iu;
const enthaelt = (text: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu').test(text);

/** Auch ohne Rechtsform suchen, aber nur bei mehrteiligen Namen, sonst träfe „Tiefbau GmbH“ jedes „Tiefbau“. */
function namensformen(n: string): string[] {
  const kurz = n.replace(RECHTSFORM, '').trim();
  return [n.trim(), ...(kurz.includes(' ') ? [kurz] : [])].filter((x) => x.length >= 3);
}

export function pruefeAusgabe(s: Stand, lv: AusschreibungsLv, fremd: Fremdnamen, veraltet: boolean): Befund[] {
  const aus: Befund[] = [], alle = mitOz(s), pos = allePositionen(lv);
  const melde = (art: Befund['art'], text: string, oz: string[] = []) => aus.push({ art, text, oz });
  const wenn = (art: Befund['art'], text: string, oz: string[]) => { if (oz.length) melde(art, text, oz); };
  const nr = (f: (x: (typeof alle)[number]['p']) => boolean) => alle.filter(({ p }) => f(p)).map((x) => x.oz);

  if (!pos.length) melde('sperre', 'Das LV enthält keine Positionen.');
  wenn('sperre', 'Menge fehlt', nr((p) => p.menge === null));
  wenn('sperre', 'Menge ist nicht größer als 0', nr((p) => p.menge !== null && !new Dez(p.menge).gt(0)));
  wenn('sperre', 'Menge hat mehr als drei Nachkommastellen', nr((p) => p.menge !== null && new Dez(p.menge).decimalPlaces() > 3));
  wenn('sperre', 'Kurztext fehlt', pos.filter((p) => !p.kurztext).map((p) => p.oz));
  wenn('sperre', 'Einheit fehlt', pos.filter((p) => !p.einheit).map((p) => p.oz));
  // Feldgrenzen des GAEB-Schemas
  wenn('sperre', 'Einheit hat mehr als vier Zeichen, das lässt GAEB nicht zu', pos.filter((p) => p.einheit.length > 4).map((p) => p.oz));
  wenn('sperre', 'Menge ist zu groß für GAEB (höchstens acht Stellen vor dem Komma)', nr((p) => p.menge !== null && new Dez(p.menge).gte(1e8)));
  if (lv.bezeichnung.length > 100) melde('sperre', 'Der Name der Maßnahme hat mehr als 100 Zeichen, das lässt GAEB nicht zu.');
  if (lv.ort.length > 60) melde('warnung', 'Der Ort hat mehr als 60 Zeichen und wird in der X83 gekürzt.');
  wenn('sperre', 'Neuer Text ist noch nicht geprüft', nr((p) => p.neu && !p.textGeprueft));

  // Reste aus den Quell-LVs
  const kopf = [lv.bezeichnung, lv.nummer, lv.ort, lv.auftraggeber, lv.strasse, lv.sitz].join('\n');
  const stellen = [...pos.map((p) => ({ wo: p.oz, t: `${p.kurztext}\n${p.langtext}` })), ...alleTitel(lv).map((t) => ({ wo: `Titel ${t.oz}`, t: t.name })), ...lv.lose.map((l) => ({ wo: `Los ${l.oz}`, t: l.name })), { wo: 'Vorbemerkungen', t: lv.vorbemerkungen }];
  const suche = (name: string, wo = stellen) => wo.filter((x) => enthaelt(x.t, name)).map((x) => x.wo);
  for (const b of new Set(fremd.bieter)) {
    const f = namensformen(b).map((n) => suche(n, [...stellen, { wo: 'Angaben', t: kopf }])).find((x) => x.length);
    if (f) melde('sperre', `Der Bietername „${b}“ steht im Text`, f);
  }
  for (const p of new Set(fremd.projekte)) {
    // Was selbst auf dem Deckblatt steht, ist kein Rest aus einem alten Projekt. Ein einzelnes Wort kann Zufall sein.
    if (p.trim().length < 4 || enthaelt(kopf, p.trim())) continue;
    wenn(/[\s\d]/.test(p.trim()) ? 'sperre' : 'warnung', `Der Name „${p}“ aus einem Quell-LV steht im Text`, suche(p.trim()));
  }
  for (const o of new Set(fremd.orte)) if (o.trim().length >= 3 && !enthaelt(kopf, o.trim())) wenn('warnung', `Der Ort „${o}“ aus einem Quell-LV steht im Text`, suche(o.trim()));
  wenn('sperre', 'Der Text nennt einen Geldbetrag', pos.filter((p) => BETRAG.test(`${p.kurztext}\n${p.langtext}`)).map((p) => p.oz));
  if (BETRAG.test(lv.vorbemerkungen)) melde('warnung', 'Die Vorbemerkungen nennen einen Geldbetrag. Bitte prüfen, ob er in die Ausschreibung gehört.');

  wenn('warnung', 'Langtext fehlt', pos.filter((p) => !p.langtext).map((p) => p.oz));
  const gleich = new Map<string, string[]>();
  for (const p of pos) { const k = `${p.kurztext}|${p.langtext}|${p.einheit}`.toLowerCase(), los = lv.lose.length > 1 ? p.oz.split('.')[0] : ''; gleich.set(`${los}|${k}`, [...(gleich.get(`${los}|${k}`) ?? []), p.oz]); }
  wenn('warnung', 'Text und Einheit kommen mehrfach vor', [...gleich.values()].filter((x) => x.length > 1).flat());
  wenn('warnung', 'Der Titel enthält keine Positionen', alleTitel(lv).filter((t) => !t.positionen.length).map((t) => t.oz));
  if (!lv.vorbemerkungen) melde('warnung', 'Es gibt noch keine Vorbemerkungen.');
  if (!lv.auftraggeber) melde('warnung', 'Der Auftraggeber fehlt auf dem Deckblatt.');
  else if (!namenszeilen(lv).length) melde('warnung', 'Die Anschrift des Auftraggebers ist unvollständig oder zu lang. In der X83 fehlt der Auftraggeber deshalb.');
  if (veraltet) melde('warnung', 'Angaben oder Regelwerte haben sich seit der Berechnung geändert. Das LV ist nicht auf dem neuesten Stand.');
  const offen = s.lv?.offen.filter((o) => o.art === 'unbekannt').length ?? 0;
  if (offen) melde('warnung', `Im LV ${offen === 1 ? 'ist 1 Angabe' : `sind ${offen} Angaben`} noch unbekannt.`);
  return aus;
}
