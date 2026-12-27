import { useState } from 'react';
import { type Ausgabeangaben, ANGABEN_LEER, mitOz } from '../kern/ausgabe/modell.ts';
import type { HandFeld, LvPosition, Stand } from '../kern/lv/stand.ts';
import { dienst } from '../speicher/client.ts';
import type { ProjektDetail } from '../speicher/projekt.ts';
import { Langtext } from './Entwurf.tsx';
import { anzahl, fehlertext, gibAus, useDaten } from './hilfen.ts';
import { Eingabe, type Setze } from './Projekt.tsx';
import { Hinweise } from './Pruefbericht.tsx';
import { Hinweis, Knopf } from './teile.tsx';

type Speichere = (s: Partial<Stand>) => Promise<string | null>;
interface Fertig { name: string; bytes: Uint8Array<ArrayBuffer>; typ: string; intern?: boolean; pruefung?: { art: 'gut' | 'warnung' | 'fehler'; text: string; punkte?: string[] } }

export function Ausgabe({ d, setze: fuehreAus, speichere }: { d: ProjektDetail; setze: Setze; speichere: Speichere }) {
  const lv = d.stand.lv, a = { ...ANGABEN_LEER, ...d.stand.ausgabe };
  const { wert: befunde, fehler: pruefFehler, neu: pruefeNeu } = useDaten(() => dienst.pruefeAusgabe(d.id), [d]);
  const { wert: quellen } = useDaten(() => dienst.vorbemerkungen(), []);
  const [fertig, setFertig] = useState<Fertig | null>(null), [fehler, setFehler] = useState('');
  if (!lv) return <><h2>Ausgeben</h2><p>Es ist noch kein LV vorhanden.</p><a className="knopf haupt" href={`#/projekt/${d.id}`}>Zur Maßnahme</a></>;
  const setze = (n: Partial<Ausgabeangaben>) => { setFertig(null); return speichere({ ausgabe: { ...a, ...n, ...(n.vorbemerkungen === '' && { kiVorbemerkungen: false }) } }); };
  const aendere = (p: LvPosition) => { setFertig(null); return speichere({ lv: { ...lv, titel: lv.titel.map((t) => ({ ...t, positionen: t.positionen.map((x) => (x.id === p.id ? p : x)) })) } }); };
  const sperren = befunde?.filter((b) => b.art === 'sperre') ?? [], warnungen = befunde?.filter((b) => b.art === 'warnung') ?? [], zu = !befunde || sperren.length > 0;
  // Alle Positionen, die eine Sperre auslösen, mit ihren Gründen. So lässt sich jede hier klären.
  const klaeren = mitOz(d.stand).map((x) => ({ ...x, gruende: sperren.filter((b) => b.oz.includes(x.oz)).map((b) => b.text) })).filter((x) => x.gruende.length);
  const mitHand = (p: LvPosition, f: HandFeld, n: Partial<LvPosition>) => aendere({ ...p, ...n, hand: [...new Set([...p.hand, f])] });
  const mache = (f: () => Promise<Fertig>) => async () => { setFehler(''); setFertig(null); try { setFertig(await f()); } catch (e) { setFehler(fehlertext(e)); } };

  const x83 = mache(async () => {
    const e = await dienst.x83(d.id), n = anzahl(e.positionen, 'Position', 'Positionen'), s = e.schema;
    return { ...e, typ: 'application/xml', pruefung: s.status === 'gueltig' ? { art: 'gut', text: `${n} fehlerfrei zurückgelesen. Die Datei entspricht dem GAEB-Schema.` }
      : s.status === 'kein-schema' ? { art: 'warnung', text: `${n} fehlerfrei zurückgelesen. Die Datei ist noch nicht am offiziellen GAEB-Schema geprüft, weil die Schemadateien fehlen. Sie lassen sich unter „Mehr“ laden.` }
      : { art: 'fehler', text: s.status === 'ungueltig' ? 'Die Datei entspricht nicht dem GAEB-Schema:' : 'Die geladenen Schemadateien sind unvollständig oder defekt:', punkte: s.fehler.slice(0, 10).map((f) => `${f.zeile ? `Zeile ${f.zeile}: ` : ''}${f.text}`) } };
  });
  const word = mache(async () => {
    const [{ schreibeWord }, x] = await Promise.all([import('../kern/ausgabe/word.ts'), dienst.ausschreibung(d.id)]);
    return { name: `${x.name}.docx`, bytes: await schreibeWord(x.lv), typ: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pruefung: { art: 'warnung', text: 'Word fragt beim Öffnen, ob Felder aktualisiert werden sollen. Bitte mit „Ja“ bestätigen, dann stimmen die Seitenzahlen im Inhaltsverzeichnis.' } };
  });
  const pdf = mache(async () => {
    const [{ schreibePdf }, x] = await Promise.all([import('../kern/ausgabe/pdf.ts'), dienst.ausschreibung(d.id)]);
    return { name: `${x.name}.pdf`, bytes: await schreibePdf(x.lv), typ: 'application/pdf' };
  });
  const excel = mache(async () => ({ ...(await dienst.excel(d.id)), typ: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', intern: true }));
  const ergebnis = (intern: boolean) => fertig && !!fertig.intern === intern && <Hinweis art="gut"><p className="umbruch"><b>{fertig.name}</b> ist erstellt.</p>
    {fertig.pruefung && <Hinweis art={fertig.pruefung.art}><p>{fertig.pruefung.text}</p>{fertig.pruefung.punkte && <ul>{fertig.pruefung.punkte.map((x) => <li key={x}>{x}</li>)}</ul>}</Hinweis>}
    <Knopf art="haupt" aktion={() => gibAus(fertig.name, fertig.bytes, fertig.typ)}>Speichern oder teilen</Knopf></Hinweis>;

  return (
    <>
      <h2>Ausgeben</h2>
      <section className="karte"><h3>Angaben für das Deckblatt</h3>
        <div className="formular">
          <Eingabe name="Nummer" label="Vergabe- oder LV-Nummer (höchstens 20 Zeichen)" wert={a.nummer} setze={(w) => setze({ nummer: w.slice(0, 20) })} />
          <Eingabe name="Auftraggeber" label="Auftraggeber" wert={a.auftraggeber} setze={(w) => setze({ auftraggeber: w })} />
          <Eingabe name="Strasse" label="Straße und Hausnummer" wert={a.strasse} setze={(w) => setze({ strasse: w })} />
          <Eingabe name="Plz" label="Postleitzahl" wert={a.plz} setze={(w) => setze({ plz: w })} />
          <Eingabe name="Sitz" label="Ort des Auftraggebers" wert={a.sitz} setze={(w) => setze({ sitz: w })} />
          {a.kiVorbemerkungen && a.vorbemerkungen && <p><span className="marke warnung">KI-Text</span> Die Vorbemerkungen enthalten Text von Copilot.</p>}
          <Langtext key={a.vorbemerkungen} name="Vorbemerkungen" wert={a.vorbemerkungen} setze={(w) => setze({ vorbemerkungen: w })} />
          {!!quellen?.length && <label>Vorbemerkungen aus einem Quell-LV anfügen<select value="" onChange={(e) => { const q = quellen.find((x) => x.id === Number(e.target.value)); if (q) void setze({ vorbemerkungen: [a.vorbemerkungen, q.text].filter(Boolean).join('\n\n') }); }}><option value="">Bitte wählen</option>{quellen.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>}
        </div></section>

      <section className="karte"><h3>Prüfbericht</h3>
        <p>Das LV ist ein Entwurf. Die App findet nur, was sich nach festen Regeln erkennen lässt. Die fachliche und vergaberechtliche Prüfung bleibt bei Ihnen.</p>
        {pruefFehler && <Hinweis art="fehler">{pruefFehler}</Hinweis>}
        {!befunde ? <p className="laden">Das LV wird geprüft …</p> : <>
          {sperren.length > 0 && <Hinweis art="fehler"><p><b>Vor der Ausgabe zu klären</b></p><ul>{sperren.map((b) => <Punkt key={b.text} {...b} />)}</ul>{klaeren.some(({ p }) => p.neu && !p.textGeprueft) && <p>Langtexte neuer Positionen entstehen automatisch aus Vorlagen. Jeder neue Text braucht eine eigene Bestätigung. Ein bestätigter Preis genügt dafür nicht.</p>}{klaeren.some(({ p }) => p.neu && !p.textGeprueft) && <p>Mit „Text und Vorlage sind geprüft“ gilt die Vorlage künftig in allen LVs als bestätigt. <a href="#/mehr">Vorlagen bearbeiten</a></p>}</Hinweis>}
          {warnungen.length > 0 && <Hinweise liste={warnungen} gesehen={d.stand.gesehen ?? []} setze={(gesehen) => speichere({ gesehen })} neu={pruefeNeu} />}
          {lv.offen.length > 0 && <details><summary className="auf">{anzahl(lv.offen.length, 'offener Punkt', 'offene Punkte')} aus der Berechnung</summary><ul>{lv.offen.map((o) => <li key={o.text}>{OFFEN[o.art]}: {o.text}</li>)}</ul></details>}
          {!befunde.length && <Hinweis art="gut">Keine Auffälligkeiten gefunden.</Hinweis>}</>}
        {klaeren.length > 0 && <details><summary className="auf">{anzahl(klaeren.length, 'Position', 'Positionen')} hier klären</summary>
          {klaeren.map(({ oz, p, gruende }) => <div className="regelwert klaeren" key={p.id}><p className="oz">{oz}</p><ul>{gruende.map((g) => <li key={g}>{g}</li>)}</ul><div className="formular">
            <Eingabe name="Kurztext" label="Kurztext" wert={p.kurztext} setze={(w) => mitHand(p, 'text', { kurztext: w })} />
            <Langtext key={p.langtext} name="Langtext" wert={p.langtext} setze={(w) => mitHand(p, 'text', { langtext: w })} />
            <div className="paar"><Eingabe name="Menge" label="Menge" zahl wert={p.menge ?? ''} setze={(w) => mitHand(p, 'menge', { menge: w || null, hinweise: p.hinweise.filter((h) => !h.startsWith('Menge fehlt')) })} />
              <Eingabe name="Einheit" label="Einheit" wert={p.einheit} setze={(w) => mitHand(p, 'text', { einheit: w })} /></div>
            {p.kiText && <p><span className="marke warnung">KI-Text</span> Der Langtext stammt von Copilot.</p>}
            {p.neu && !p.textGeprueft && <Knopf aktion={() => aendere({ ...p, textGeprueft: true })}>Text ist geprüft</Knopf>}
            {p.neu && !p.textGeprueft && p.leistung !== null && !p.hand.includes('text') && <Knopf aktion={async () => { setFertig(null); setFehler(await fuehreAus(() => dienst.gibVorlageFrei(d.id, p.id)) ?? ''); }}>Text und Vorlage sind geprüft</Knopf>}</div></div>)}</details>}
        <a href={`#/projekt/${d.id}/lv`}>Positionen im LV ändern</a></section>

      <section className="karte"><h3>Ausschreibung ohne Preise</h3>
        <p>Diese Dateien enthalten keine Preise, keine Bieternamen und keine Hinweise auf Ihre Quell-LVs.</p>
        <div className="reihe"><Knopf art="haupt" disabled={zu} aktion={x83}>GAEB X83</Knopf><Knopf disabled={zu} aktion={word}>Word</Knopf><Knopf disabled={zu} aktion={pdf}>PDF</Knopf></div>
        {sperren.length > 0 && <p className="neben">Möglich, sobald die Punkte oben geklärt sind.</p>}
        {ergebnis(false)}</section>

      <section className="karte"><h3>Intern mit Preisen</h3>
        <p>Excel mit Formeln, Preisherkunft, Rechenwegen, offenen Punkten und Prüfbericht. <b>Vertraulich, nicht weitergeben.</b></p>
        <div className="formular"><Eingabe name="Umsatzsteuer" label="Umsatzsteuer (%)" zahl pruefe={(t) => (Number(t.replace(',', '.')) > 100 ? 'Mehr als 100 % ist nicht möglich' : null)} wert={a.ust} setze={(w) => setze({ ust: w || ANGABEN_LEER.ust })} /></div>
        <Knopf aktion={excel}>Excel erstellen</Knopf>
        {ergebnis(true)}</section>
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <p className="neben">Das Ergebnis ist ein Entwurf. Die fachliche und vergaberechtliche Prüfung bleibt bei Ihnen.</p>
    </>
  );
}

const OFFEN = { unbekannt: 'Noch unbekannt', annahme: 'Annahme', hinweis: 'Hinweis' };
const ZEIGE = 8;
const Punkt = ({ text, oz }: { text: string; oz: string[] }) => <li><Stelle text={text} oz={oz} /></li>;
export const Stelle = ({ text, oz }: { text: string; oz: string[] }) => <>{text}{oz.length > 1 && ` (${oz.length} Stellen)`}{oz.length > 0 && `: ${oz.slice(0, ZEIGE).join(', ')}${oz.length > ZEIGE ? ` und ${oz.length - ZEIGE} weitere` : ''}`}</>;
