import { useState } from 'react';
import { mitOz } from '../kern/ausgabe/modell.ts';
import { type Auftrag, MAX_TEXTE, vergleiche, type Vorschlag } from '../kern/copilot/bruecke.ts';
import { dienst } from '../speicher/client.ts';
import type { ProjektDetail } from '../speicher/projekt.ts';
import { anzahl, fehlertext, useDaten } from './hilfen.ts';
import { zwischenablage } from './kanal.ts';
import type { Setze } from './Projekt.tsx';
import { Hinweis, Knopf } from './teile.tsx';

const AUFTRAG: Record<Auftrag, string> = { langtexte: 'Langtexte formulieren', leistungen: 'Fehlende Leistungen vorschlagen', vorbemerkungen: 'Vorbemerkungen anpassen' };

export function Copilot({ d, setze }: { d: ProjektDetail; setze: Setze }) {
  const { wert: anfrage, neu } = useDaten(() => dienst.copilotText(d.id), [d.id]);
  const [auftrag, setAuftrag] = useState<Auftrag>('langtexte'), [wahl, setWahl] = useState<string[]>([]), [alle, setAlle] = useState(false);
  const [kopiert, setKopiert] = useState(false), [antwort, setAntwort] = useState(''), [ergebnis, setErgebnis] = useState<{ vorschlaege: Vorschlag[]; abgelehnt: string[] } | null>(null);
  const [erledigt, setErledigt] = useState<Record<string, 'ja' | 'nein'>>({}), [fehler, setFehler] = useState<{ wo: 'text' | 'antwort' | string; t: string } | null>(null);
  if (!d.stand.lv) return <><h2>Copilot-Brücke</h2><p>Es ist noch kein LV vorhanden.</p></>;
  const liste = mitOz(d.stand).filter(({ p }) => p.kurztext && (alle || !p.langtext || (p.neu && !p.textGeprueft)));
  const leeren = () => { setErgebnis(null); setErledigt({}); setFehler(null); setKopiert(false); };
  const versuche = async (wo: string, f: () => Promise<unknown>) => { setFehler(null); try { await f(); } catch (e) { setFehler({ wo, t: fehlertext(e) }); } };
  const zeigeFehler = (wo: string) => fehler?.wo === wo && <Hinweis art="fehler">{fehler.t}</Hinweis>;

  return (
    <>
      <h2>Copilot-Brücke</h2>
      <p>Die App sendet nichts. Sie kopieren den Text selbst in Microsoft Copilot und fügen die Antwort hier ein.</p>

      <section className="karte"><h3>1. Text erstellen</h3><div className="formular">
        <label>Aufgabe<select value={auftrag} onChange={(e) => setAuftrag(e.target.value as Auftrag)}>{Object.entries(AUFTRAG).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        {auftrag === 'langtexte' && <>
          <label className="haken"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} />Auch Positionen mit geprüftem Text zeigen</label>
          {liste.length ? <details open={liste.length <= 10}><summary className="auf">Positionen wählen ({wahl.length} von höchstens {MAX_TEXTE})</summary>
            {liste.map(({ oz, p }) => <label className="auswahl" key={p.id}><input type="checkbox" checked={wahl.includes(p.id)} disabled={!wahl.includes(p.id) && wahl.length >= MAX_TEXTE} onChange={(e) => setWahl(e.target.checked ? [...wahl, p.id] : wahl.filter((x) => x !== p.id))} /><span className="umbruch"><span className="oz">{oz}</span> {p.kurztext}</span></label>)}</details>
            : <p>Alle Texte sind geprüft. Weitere Positionen erscheinen mit dem Häkchen oben.</p>}</>}
        <Knopf art="haupt" disabled={auftrag === 'langtexte' && !wahl.length} aktion={() => versuche('text', async () => { await dienst.erstelleCopilotText(d.id, auftrag, wahl); leeren(); setAntwort(''); neu(); })}>Text erstellen</Knopf>
        {zeigeFehler('text')}</div></section>

      {anfrage && <section className="karte"><h3>2. Prüfen und kopieren</h3>
        <p>Aufgabe: {AUFTRAG[anfrage.auftrag]}. Dies ist der vollständige Text. <b>Bitte lesen Sie ihn vor dem Kopieren.</b> Namen ohne Anrede erkennt die App nicht von selbst. Fehlende Begriffe ergänzen Sie unter <a href="#/mehr">Mehr</a> bei „Zusätzlich vor Copilot verbergen“ und erstellen den Text neu.</p>
        <pre className="kopiertext" tabIndex={0} aria-label="Text für Copilot">{anfrage.text}</pre>
        {anfrage.ersetzt.length > 0 ? <details><summary className="auf">{anzahl(anfrage.ersetzt.length, 'Angabe ist', 'Angaben sind')} ersetzt</summary><p className="neben">Diese Liste bleibt auf dem Gerät und wird nicht kopiert.</p><dl>{anfrage.ersetzt.flatMap((e) => [<dt key={e.platzhalter}>{e.platzhalter}</dt>, <dd key={`${e.platzhalter}w`}>{e.wert}</dd>])}</dl></details> : <p className="neben">Keine Namen oder Beträge gefunden.</p>}
        <Knopf art="haupt" aktion={() => versuche('kopie', async () => { try { await zwischenablage.uebergib(anfrage.text); } catch { throw new Error('Das Kopieren hat nicht geklappt. Bitte den Text oben markieren und selbst kopieren.'); } setKopiert(true); })}>{kopiert ? 'Kopiert' : 'Text kopieren'}</Knopf>
        {zeigeFehler('kopie')}</section>}

      {anfrage && <section className="karte"><h3>3. Antwort einfügen</h3><div className="formular">
        <label>Antwort von Copilot<textarea rows={5} value={antwort} onChange={(e) => setAntwort(e.target.value)} /></label>
        <Knopf disabled={!antwort.trim()} aktion={() => versuche('antwort', async () => { setErgebnis(null); setErledigt({}); setErgebnis(await dienst.pruefeCopilotAntwort(d.id, antwort)); })}>Antwort prüfen</Knopf>
        {zeigeFehler('antwort')}</div></section>}

      {ergebnis && <section className="karte"><h3>4. Vergleichen und übernehmen</h3>
        <p>Noch ist nichts geändert. Jeder Vorschlag braucht Ihre Bestätigung. Übernommene Texte bleiben als „KI-Text“ markiert.</p>
        {ergebnis.abgelehnt.length > 0 && <Hinweis art="warnung"><p>Nicht verwendet:</p><ul>{ergebnis.abgelehnt.map((x, i) => <li key={i}>{x}</li>)}</ul></Hinweis>}
        {!ergebnis.vorschlaege.length && <p>Die Antwort enthält keinen brauchbaren Vorschlag.</p>}
        {ergebnis.vorschlaege.map((v) => <div className="befund" key={v.nr} data-testid="vorschlag">
          <p className="titel">{v.art === 'vorbemerkungen' ? 'Vorbemerkungen' : v.kurztext}</p>
          {v.art === 'leistung' && <><p className="neben">Neu in „{v.titelname}“, Einheit {v.einheit || 'fehlt'}</p>{v.begruendung && <p>Begründung: {v.begruendung}</p>}</>}
          {v.hinweise.length > 0 && <Hinweis art="warnung"><ul className="schlicht">{v.hinweise.map((h) => <li key={h}>{h}</li>)}</ul></Hinweis>}
          {v.art === 'leistung' ? <div className="vergleich"><ins>{v.langtext || 'ohne Langtext'}</ins></div> : <><Vergleich vorher={v.vorher} nachher={v.nachher} />
            <details><summary className="auf">Vorher und nachher einzeln</summary><p><b>Vorher</b></p><p className="langtext">{v.vorher || 'kein Text'}</p><p><b>Nachher</b></p><p className="langtext">{v.nachher}</p></details></>}
          {erledigt[v.nr] === 'ja' ? <Hinweis art="gut">Übernommen, markiert als „KI-Text“.{v.art === 'langtext' && ' Vor der Ausgabe ist der Text noch zu bestätigen.'}{v.art === 'leistung' && ' Menge und Preis fehlen noch, der Text ist zu bestätigen.'}</Hinweis> : erledigt[v.nr] === 'nein' ? <p className="neben">Verworfen.</p>
            : <div className="reihe"><Knopf art="haupt" aktion={async () => { const f = await setze(() => dienst.uebernimmVorschlag(d.id, v)); if (f) setFehler({ wo: v.nr, t: f }); else { setFehler(null); setErledigt((x) => ({ ...x, [v.nr]: 'ja' })); } }}>Übernehmen</Knopf><Knopf aktion={() => setErledigt((x) => ({ ...x, [v.nr]: 'nein' }))}>Verwerfen</Knopf></div>}
          {zeigeFehler(v.nr)}</div>)}
        <a href={`#/projekt/${d.id}/ausgabe`}>Zum Prüfbericht</a></section>}
    </>
  );
}

const Vergleich = ({ vorher, nachher }: { vorher: string; nachher: string }) =>
  <div className="vergleich" role="group" aria-label="Vergleich: entfallener Text durchgestrichen, neuer Text unterstrichen">{vergleiche(vorher, nachher).map((t, i) => (t.art === 'gleich' ? <span key={i}>{t.text}</span> : t.art === 'neu' ? <ins key={i}>{t.text}</ins> : <del key={i}>{t.text}</del>))}</div>;
