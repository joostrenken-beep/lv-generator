import { betrag, normverweise, OFFENE_STELLE, produktangaben } from '../ausgabe/fundstellen.ts';
import { bereinige, BIETERFELD } from '../ausgabe/modell.ts';
import { enttarne, type Ersetzung, type Tarnung } from './tarnung.ts';

/** Weg zum KI-Dienst. Heute nur die Zwischenablage; eine freigegebene direkte Anbindung wäre eine zweite Umsetzung. */
export interface KiKanal { readonly name: string; uebergib(text: string): Promise<void> }

/** Mehr Positionen machen die Antwort zu lang und fehleranfällig. */
export const MAX_TEXTE = 15;
export type Auftrag = 'langtexte' | 'leistungen' | 'vorbemerkungen';
/** Bleibt auf dem Gerät und ordnet die Antwort wieder zu. Nur text wird kopiert. */
export interface CopilotAnfrage { kennung: string; auftrag: Auftrag; text: string; ersetzt: Ersetzung[]; /** Nummer in der Anfrage → Position oder Titel */ bezug: Record<string, string> }

export interface Material {
  angaben: { frage: string; antwort: string }[]; haltungen: string[];
  positionen: { id: string; kurztext: string; langtext: string; einheit: string }[];
  titel: { id: string; name: string; los: string }[]; vorbemerkungen: string;
}
export type Vorschlag = { nr: string; hinweise: string[] } & (
  | { art: 'langtext'; position: string; kurztext: string; vorher: string; nachher: string }
  | { art: 'leistung'; titel: string; titelname: string; kurztext: string; langtext: string; einheit: string; begruendung: string }
  | { art: 'vorbemerkungen'; vorher: string; nachher: string });
/** Meldung ist deutsch und darf dem Nutzer gezeigt werden. */
export class CopilotFehler extends Error {}

const AUFGABE: Record<Auftrag, string> = {
  langtexte: 'Formuliere für jede unten aufgeführte Position einen vollständigen, eindeutigen Langtext. Nutze den vorhandenen Text als Grundlage.',
  leistungen: 'Prüfe, welche Leistungen nach den Angaben zur Maßnahme im Leistungsverzeichnis fehlen könnten. Schlage höchstens zehn fehlende Leistungen vor. Wiederhole keine vorhandene Leistung.',
  vorbemerkungen: 'Überarbeite die Vorbemerkungen so, dass sie zu den Angaben zur Maßnahme passen. Übernimm Passendes, streiche Unpassendes und ergänze Fehlendes.',
};
const FORMAT: Record<Auftrag, string> = {
  langtexte: '"texte": [{"nr": "P1", "langtext": "…"}]',
  leistungen: '"leistungen": [{"titel": "T1", "kurztext": "…", "langtext": "…", "einheit": "m", "begruendung": "…"}]',
  vorbemerkungen: '"vorbemerkungen": "…"',
};

/** Baut den Text für Copilot. Mengen, Preise, Quellen und Schachtnamen sind nicht enthalten. */
export function baueAnfrage(auftrag: Auftrag, m: Material, tarnung: Tarnung, kennung: string): CopilotAnfrage {
  const bezug: Record<string, string> = {}, teile: string[] = [];
  const nr = (b: string, i: number, id: string) => { bezug[`${b}${i + 1}`] = id; return `${b}${i + 1}`; };
  const angaben = m.angaben.map((a) => `- ${a.frage} ${a.antwort}`);
  if (auftrag === 'leistungen') angaben.push(...m.haltungen.map((h) => `- ${h}`));
  if (angaben.length) teile.push(`Angaben zur Maßnahme:\n${angaben.join('\n')}`);
  if (auftrag === 'langtexte') teile.push(`Positionen:\n${m.positionen.map((p, i) => `${nr('P', i, p.id)} | ${p.kurztext} | Einheit ${p.einheit}\nVorhandener Text: ${p.langtext || 'keiner'}`).join('\n\n')}`);
  if (auftrag === 'leistungen') teile.push(`Titel des Leistungsverzeichnisses:\n${m.titel.map((t, i) => `${nr('T', i, t.id)} | ${[t.los, t.name].filter(Boolean).join(', ')}`).join('\n')}`, `Vorhandene Leistungen:\n${m.positionen.map((p) => `- ${p.kurztext} (${p.einheit})`).join('\n')}`);
  if (auftrag === 'vorbemerkungen') teile.push(`Vorhandene Vorbemerkungen:\n${m.vorbemerkungen || 'keine'}`);
  const text = `Du unterstützt einen Bauingenieur beim Leistungsverzeichnis für eine Maßnahme im Kanalbau oder in der Kanalsanierung. Das Netz ist ein Trennsystem.

Aufgabe:
${AUFGABE[auftrag]}

Regeln:
- Schreibe auf Deutsch, sachlich und knapp.
- Bleibe produktneutral. Nenne keine Hersteller, Marken oder Produktnamen.
- Nenne keine Preise und keine Mengen.
- Nenne Normen und Regelwerke nur, wenn sie schon im vorhandenen Text stehen.
- Erfinde nichts. Fehlt eine Angabe, schreibe an die Stelle [prüfen: was fehlt].
- Lass Ausdrücke in eckigen Klammern wie [ORT_1] oder [Bieterangabe 1] unverändert.

${tarnung.tarne(teile.join('\n\n'))}

Antworte nur mit JSON in einem Codeblock, ohne weiteren Text, genau in diesem Format:
{"kennung": "${kennung}", ${FORMAT[auftrag]}}
Zeilenumbrüche innerhalb eines Textes schreibst du als \\n.`;
  return { kennung, auftrag, text, ersetzt: tarnung.ersetzt, bezug };
}

/** Echte Zeilenumbrüche in Zeichenketten und überzählige Kommas machen JSON ungültig, kommen beim Kopieren aber vor. */
function repariere(t: string): string {
  let aus = '', drin = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (drin && c === '\\') { aus += c + (t[++i] ?? ''); continue; }
    if (c === '"') drin = !drin;
    aus += drin && c === '\n' ? '\\n' : drin && c === '\r' ? '' : drin && c === '\t' ? ' ' : c;
  }
  return aus.replace(/,(\s*[}\]])/g, '$1');
}
function leseJson(t: string): Record<string, unknown> {
  const von = t.indexOf('{'), bis = t.lastIndexOf('}');
  if (von < 0 || bis <= von) throw new CopilotFehler('In der Antwort steht kein JSON. Bitte kopieren Sie den ganzen Codeblock aus Copilot.');
  const roh = t.slice(von, bis + 1);
  for (const x of [roh, repariere(roh), repariere(roh.replace(/[“”„]/g, '"'))]) {
    try { const j: unknown = JSON.parse(x); if (j && typeof j === 'object' && !Array.isArray(j)) return j as Record<string, unknown>; } catch { /* nächste Lesart */ }
  }
  throw new CopilotFehler('Das JSON in der Antwort ist unvollständig oder fehlerhaft. Bitte lassen Sie Copilot die Antwort noch einmal ausgeben.');
}

/** Wandelt die Antwort in Vorschläge um. Nichts wird übernommen; fremde oder unklare Teile werden abgelehnt. */
export function leseAntwort(antwort: string, a: CopilotAnfrage, m: Material, produktwoerter: string[]): { vorschlaege: Vorschlag[]; abgelehnt: string[] } {
  const j = leseJson(antwort), abgelehnt: string[] = [], vorschlaege: Vorschlag[] = [];
  if (j.kennung !== a.kennung) throw new CopilotFehler('Die Antwort gehört nicht zur letzten Anfrage. Bitte kopieren Sie die Antwort auf den zuletzt erstellten Text oder erstellen Sie ihn neu.');
  const text = (x: unknown, max = 8000) => (typeof x === 'string' ? bereinige(enttarne(x, a.ersetzt)).slice(0, max) : '');
  const liste = (x: unknown): Record<string, unknown>[] => { if (!Array.isArray(x)) throw new CopilotFehler('Die Antwort hat nicht das verlangte Format.'); return x.filter((y): y is Record<string, unknown> => !!y && typeof y === 'object'); };
  const pruefe = (neu: string, alt: string): string[] => {
    const normen = normverweise(neu).filter((n) => !normverweise(alt).includes(n)), offen = [...new Set(neu.match(OFFENE_STELLE) ?? [])], felder = (t: string) => t.match(BIETERFELD)?.length ?? 0;
    return [
      ...(offen.length ? [`Noch zu ergänzen: ${offen.join(', ')}`] : []), ...(normen.length ? [`Neu genannte Normen, bitte prüfen: ${normen.join(', ')}`] : []),
      ...(betrag().test(neu) ? ['Der Text nennt einen Geldbetrag.'] : []), ...(felder(neu) < felder(alt) ? ['Ein Feld für den Bieter ist entfallen.'] : []),
      ...produktangaben(neu, produktwoerter).filter((p) => !alt.includes(p)).map((p) => `„${p}“ klingt nach einem bestimmten Produkt.`),
    ];
  };
  if (a.auftrag === 'langtexte') {
    const gesehen = new Set<string>();
    for (const x of liste(j.texte)) {
      const nr = String(x.nr ?? ''), p = m.positionen.find((y) => y.id === a.bezug[nr]), nachher = text(x.langtext);
      if (!p || gesehen.has(nr)) { abgelehnt.push(`Eintrag „${nr.slice(0, 20) || 'ohne Nummer'}“ lässt sich keiner Position zuordnen.`); continue; }
      gesehen.add(nr);
      if (!nachher) abgelehnt.push(`${p.kurztext}: Der Text ist leer.`);
      else if (nachher === bereinige(p.langtext)) abgelehnt.push(`${p.kurztext}: Der Text ist unverändert.`);
      else vorschlaege.push({ nr, art: 'langtext', position: p.id, kurztext: p.kurztext, vorher: p.langtext, nachher, hinweise: pruefe(nachher, p.langtext) });
    }
    for (const [nr, id] of Object.entries(a.bezug)) if (!gesehen.has(nr)) abgelehnt.push(`${m.positionen.find((p) => p.id === id)?.kurztext ?? nr}: In der Antwort fehlt der Text.`);
  } else if (a.auftrag === 'leistungen') {
    for (const [i, x] of liste(j.leistungen).entries()) {
      const t = m.titel.find((y) => y.id === a.bezug[String(x.titel ?? '')]), kurztext = text(x.kurztext, 200).replace(/\n+/g, ' '), einheit = text(x.einheit, 20), langtext = text(x.langtext);
      if (!t || !kurztext) { abgelehnt.push(`Vorschlag ${i + 1}: ${kurztext ? 'Der Titel ist unbekannt.' : 'Der Kurztext fehlt.'}`); continue; }
      const doppelt = m.positionen.some((p) => p.kurztext.toLowerCase() === kurztext.toLowerCase());
      vorschlaege.push({ nr: `L${i + 1}`, art: 'leistung', titel: t.id, titelname: [t.los, t.name].filter(Boolean).join(', '), kurztext, langtext, einheit, begruendung: text(x.begruendung, 1000),
        hinweise: [...(doppelt ? ['Eine Position mit diesem Kurztext gibt es schon.'] : []), ...(!einheit ? ['Die Einheit fehlt.'] : einheit.length > 4 ? ['Die Einheit ist zu lang für GAEB.'] : []), ...pruefe(`${kurztext}\n${langtext}`, '')] });
    }
  } else {
    const nachher = text(j.vorbemerkungen, 60_000);
    if (!nachher) throw new CopilotFehler('Die Antwort enthält keine Vorbemerkungen.');
    if (nachher === bereinige(m.vorbemerkungen)) abgelehnt.push('Die Vorbemerkungen sind unverändert.');
    else vorschlaege.push({ nr: 'V', art: 'vorbemerkungen', vorher: m.vorbemerkungen, nachher, hinweise: pruefe(nachher, m.vorbemerkungen) });
  }
  return { vorschlaege, abgelehnt };
}

export interface Textteil { art: 'gleich' | 'weg' | 'neu'; text: string }
/** Wortweiser Vergleich für die Vorher-Nachher-Ansicht. Sehr lange Texte erscheinen als Ganzes alt und neu. */
export function vergleiche(alt: string, neu: string): Textteil[] {
  const a = alt.split(/(?<=\s)/), b = neu.split(/(?<=\s)/);
  if (a.length * b.length > 4_000_000) return [{ art: 'weg', text: alt }, { art: 'neu', text: neu }];
  const n = b.length + 1, l = new Uint16Array((a.length + 1) * n);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) l[i * n + j] = a[i]!.trim() === b[j]!.trim() ? l[(i + 1) * n + j + 1]! + 1 : Math.max(l[(i + 1) * n + j]!, l[i * n + j + 1]!);
  const aus: Textteil[] = [], dazu = (art: Textteil['art'], text: string) => { const v = aus.at(-1); if (v?.art === art) v.text += text; else if (text) aus.push({ art, text }); };
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i]!.trim() === b[j]!.trim()) { dazu('gleich', b[j]!); i++; j++; } else if (l[(i + 1) * n + j]! >= l[i * n + j + 1]!) dazu('weg', a[i++]!); else dazu('neu', b[j++]!);
  }
  while (i < a.length) dazu('weg', a[i++]!);
  while (j < b.length) dazu('neu', b[j++]!);
  return aus;
}
