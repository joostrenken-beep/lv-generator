import { type Antworten, mitVerfahren, pruefe } from '../lv/fragen.ts';
import type { Stand } from '../lv/stand.ts';
import { Dez } from '../zahl.ts';
import { betrag, daten, enthaelt, namensformen, normverweise, OFFENE_STELLE, produktangaben, projektnummern, strassen } from './fundstellen.ts';
import type { Pruefregeln } from './pruefregeln.ts';
import { allePositionen, alleTitel, type AusschreibungsLv, mitOz, namenszeilen } from './modell.ts';

export const THEMEN = ['Fehlende Angaben', 'Doppelt oder widersprüchlich', 'Abgleich mit Ihren Antworten', 'Reste aus anderen Projekten', 'Produkte und Normen', 'Bewusst bestätigen'] as const;
export type Thema = typeof THEMEN[number];
/** sperre: verhindert X83, Word und PDF · warnung: bitte prüfen */
export interface Befund { art: 'sperre' | 'warnung'; thema: Thema; text: string; oz: string[]; /** Normverweis, den der Nutzer freigeben kann */ norm?: string }
/** Namen aus den eingelesenen LVs, die nicht in eine Ausschreibung gehören */
export interface Fremdnamen { bieter: string[]; projekte: string[]; orte: string[] }

/** Was der Datendienst zusätzlich weiß. Alles nur für den Bericht, nichts davon gelangt in die Ausschreibung. */
export interface Zusatz {
  regeln: Pruefregeln; /** Namen, die nicht in Texten stehen sollen: eigene Liste und Bieterangaben aus Quell-LVs */ produkte: string[];
  /** Art der Quellposition je Position */ quellart: Map<string, string>;
  /** nach heutigen Angaben nötig, aber nicht im LV */ fehlt: string[]; /** Positionen (id), die nach heutigen Angaben nicht mehr nötig sind */ ueberzaehlig: Set<string>;
  normen: Record<string, 'frei' | 'veraltet'>;
}
export const befundSchluessel = (b: Befund): string => `${b.text}|${b.oz.join()}`;

export function pruefeAusgabe(s: Stand, lv: AusschreibungsLv, fremd: Fremdnamen, veraltet: boolean, zusatz: Zusatz): Befund[] {
  const aus: Befund[] = [], alle = mitOz(s), pos = allePositionen(lv);
  let thema: Thema = 'Fehlende Angaben';
  const melde = (art: Befund['art'], text: string, oz: string[] = []) => aus.push({ art, thema, text, oz });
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
  wenn('sperre', 'Der Text enthält noch eine offene Stelle in eckigen Klammern', [...pos.filter((p) => `${p.kurztext}\n${p.langtext}`.match(OFFENE_STELLE)).map((p) => p.oz), ...(lv.vorbemerkungen.match(OFFENE_STELLE) ? ['Vorbemerkungen'] : [])]);

  // Reste aus den Quell-LVs
  thema = 'Reste aus anderen Projekten';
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
  wenn('sperre', 'Der Text nennt einen Geldbetrag', pos.filter((p) => betrag().test(`${p.kurztext}\n${p.langtext}`)).map((p) => p.oz));
  if (betrag().test(lv.vorbemerkungen)) melde('warnung', 'Die Vorbemerkungen nennen einen Geldbetrag. Bitte prüfen, ob er in die Ausschreibung gehört.');

  const sammle = (f: (t: string) => string[], text: (x: string) => string, zusaetzlich: (x: string) => Partial<Befund> = () => ({})) => {
    const m = new Map<string, string[]>();
    for (const x of stellen) for (const y of f(x.t)) m.set(y, [...(m.get(y) ?? []), x.wo]);
    for (const [k, oz] of m) aus.push({ art: 'warnung', thema, text: text(k), oz, ...zusaetzlich(k) });
  };
  sammle((t) => strassen(t, zusatz.regeln.keineStrassennamen).filter((x) => !enthaelt(kopf, x)), (x) => `„${x}“ könnte ein Straßenname aus einem anderen Projekt sein`);
  sammle(daten, (x) => `Der Text nennt eine Zeitangabe: „${x}“`);
  sammle((t) => projektnummern(t).filter((x) => !lv.nummer || !enthaelt(x, lv.nummer)), (x) => `„${x}“ könnte eine alte Projektnummer sein`);

  thema = 'Produkte und Normen';
  const produkte = [...new Set(zusatz.produkte.map((x) => x.trim()).filter((x) => x.length >= 3))];
  sammle((t) => produkte.filter((x) => enthaelt(t, x)), (x) => `Der Produktname „${x}“ steht im Text`);
  sammle((t) => produktangaben(t, zusatz.regeln.produktwoerter), (x) => `„${x}“ klingt nach einem bestimmten Produkt oder Hersteller`);
  sammle((t) => normverweise(t).filter((n) => zusatz.normen[n] !== 'frei'), (n) => (zusatz.normen[n] === 'veraltet' ? `Der Normverweis „${n}“ ist als veraltet markiert` : `Der Normverweis „${n}“ ist noch nicht freigegeben`), (norm) => ({ norm }));

  thema = 'Fehlende Angaben';
  wenn('warnung', 'Langtext fehlt', pos.filter((p) => !p.langtext).map((p) => p.oz));
  wenn('warnung', 'Preis fehlt, die Kostenschätzung ist unvollständig', nr((p) => p.ep === null));
  wenn('warnung', 'Preis ist nur angenommen', nr((p) => p.ep !== null && !!p.preisAnnahme));
  wenn('warnung', 'Der Titel enthält keine Positionen', alleTitel(lv).filter((t) => !t.positionen.length).map((t) => t.oz));
  if (!lv.vorbemerkungen) melde('warnung', 'Es gibt noch keine Vorbemerkungen.');
  if (!lv.auftraggeber) melde('warnung', 'Der Auftraggeber fehlt auf dem Deckblatt.');
  else if (!namenszeilen(lv).length) melde('warnung', 'Die Anschrift des Auftraggebers ist unvollständig oder zu lang. In der X83 fehlt der Auftraggeber deshalb.');
  const offen = s.lv?.offen.filter((o) => o.art === 'unbekannt').length ?? 0;
  if (offen) melde('warnung', `Im LV ${offen === 1 ? 'ist 1 Angabe' : `sind ${offen} Angaben`} noch unbekannt. Die Liste steht im LV unter „offene Punkte“.`);

  thema = 'Doppelt oder widersprüchlich';
  const gleich = new Map<string, string[]>();
  for (const p of pos) { const k = `${p.kurztext}|${p.langtext}|${p.einheit}`.toLowerCase(), los = lv.lose.length > 1 ? p.oz.split('.')[0] : ''; gleich.set(`${los}|${k}`, [...(gleich.get(`${los}|${k}`) ?? []), p.oz]); }
  wenn('warnung', 'Text und Einheit kommen mehrfach vor', [...gleich.values()].filter((x) => x.length > 1).flat());
  const a: Antworten = mitVerfahren(s.antworten, s.haltungen);
  for (const w of zusatz.regeln.widersprueche) if (pruefe(w.wenn, a) === 'ja' && (!w.ohne || pruefe(w.ohne, a) === 'nein')) melde('warnung', w.text);
  pruefeHaltungen(s, a, zusatz.regeln.tiefensprung, melde);
  if (veraltet) melde('warnung', 'Angaben oder Regelwerte haben sich seit der Berechnung geändert. Das LV ist nicht auf dem neuesten Stand.');

  thema = 'Abgleich mit Ihren Antworten';
  for (const f of zusatz.fehlt) melde('warnung', `Nach Ihren Angaben nötig, aber nicht im LV: ${f}`);
  const text = stellen.map((x) => x.t).join('\n').toLowerCase();
  for (const x of zusatz.regeln.antworten) if (pruefe({ [x.frage]: [x.antwort] }, a) === 'ja' && !x.suche.some((y) => text.includes(y))) melde('warnung', `Angegeben ist „${x.antwort}“, aber weder eine Position noch die Vorbemerkungen gehen darauf ein.`);
  wenn('warnung', 'Von Hand ergänzt, ohne Bezug zu Ihren Antworten', nr((p) => p.leistung === null));
  wenn('warnung', 'Nach den heutigen Angaben nicht mehr nötig', nr((p) => zusatz.ueberzaehlig.has(p.id)));

  thema = 'Bewusst bestätigen';
  const ART: Record<string, string> = { bedarf: 'einer Bedarfsposition', alternativ: 'einer Alternativposition', grund: 'einer Grundposition mit Alternativen' };
  for (const [k, name] of Object.entries(ART)) wenn('warnung', `Stammt aus ${name}, steht hier aber als normale Position`, nr((p) => zusatz.quellart.get(p.id)?.startsWith(k) ?? false));
  wenn('warnung', 'Der Text stammt von Copilot und ist von Ihnen bestätigt', nr((p) => !!p.kiText && p.textGeprueft));
  if (s.ausgabe?.kiVorbemerkungen && lv.vorbemerkungen) melde('warnung', 'Die Vorbemerkungen enthalten Text von Copilot. Bitte fachlich und vergaberechtlich prüfen.', ['Vorbemerkungen']);
  // Reihenfolge der Themen wie in der Anzeige, Sperren zuerst
  return aus.sort((x, y) => Number(y.art === 'sperre') - Number(x.art === 'sperre') || THEMEN.indexOf(x.thema) - THEMEN.indexOf(y.thema));
}

function pruefeHaltungen(s: Stand, a: Antworten, tiefensprung: number, melde: (art: Befund['art'], text: string) => void): void {
  const name = (h: Stand['haltungen'][number]) => `${h.von || '?'} bis ${h.bis || '?'}`, gesehen = new Set<string>(), tiefen = new Map<string, number[]>();
  for (const h of s.haltungen) {
    const k = [h.kanal, ...[h.von, h.bis].sort()].join('|');
    if (h.von && h.bis && gesehen.has(k)) melde('warnung', `Die Haltung ${name(h)} steht mehrfach in der Haltungsliste.`);
    gesehen.add(k);
    if (h.von && h.von === h.bis) melde('warnung', `Die Haltung ${name(h)} beginnt und endet am selben Schacht.`);
    if ((a.system === 'Schmutzwasser' || a.system === 'Regenwasser') && h.kanal && h.kanal !== a.system) melde('warnung', `Die Haltung ${name(h)} ist als ${h.kanal} eingetragen, die Maßnahme aber nur als ${a.system}.`);
    for (const [schacht, t] of [[h.von, h.tiefeAnfang], [h.bis, h.tiefeEnde]] as const) if (schacht && t) tiefen.set(schacht, [...(tiefen.get(schacht) ?? []), Number(t)]);
  }
  if (a.system === 'beide' && s.haltungen.every((h) => h.kanal) && new Set(s.haltungen.map((h) => h.kanal)).size === 1) melde('warnung', `Angegeben sind Schmutz- und Regenwasser, die Haltungsliste enthält aber nur ${s.haltungen[0]!.kanal}.`);
  for (const [schacht, t] of tiefen) if (Math.max(...t) - Math.min(...t) >= tiefensprung) melde('warnung', `Am Schacht ${schacht} unterscheiden sich die Tiefen der Haltungen um ${(Math.max(...t) - Math.min(...t)).toFixed(2).replace('.', ',')} m.`);
}
