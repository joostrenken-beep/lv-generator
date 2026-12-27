import { useState } from 'react';
import { dienst } from '../speicher/client.ts';
import type { Langtextvorlage } from '../speicher/projekt.ts';
import { fehlertext, useDaten } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

/** Vorlagen für die Langtexte neuer Positionen: ändern und freigeben. */
export function Langtextvorlagen() {
  const { wert: v, neu } = useDaten(() => dienst.langtextvorlagen(), []), { wert: platz } = useDaten(() => dienst.platzhalter(), []);
  if (!v || !platz) return null;
  const offen = v.filter((x) => !x.geprueft).length;
  return (
    <section className="karte"><h3>Langtextvorlagen</h3>
      <p>Aus diesen Vorlagen entstehen die Langtexte neuer Positionen ohne Quelle. Geänderte Texte erscheinen nach „Neu berechnen“ im LV.</p>
      <p>Texte aus einer freigegebenen Vorlage müssen Sie im LV nicht mehr einzeln bestätigen.</p>
      <p className="neben">{offen ? `${offen} von ${v.length} Vorlagen fachlich zu prüfen` : 'Alle Vorlagen sind freigegeben.'}</p>
      <details><summary className="auf">Vorlagen ansehen und ändern</summary>
        <details><summary className="auf">Platzhalter</summary><p>Ein Platzhalter wird durch die Angabe zur Maßnahme ersetzt. Ist sie unbekannt, entfällt die ganze Zeile. „[Bieterangabe 1]“ wird zu einem Feld für den Bieter.</p>
          <ul className="schlicht">{platz.map((p) => <li key={p.name}><b>{`{${p.name}}`}</b> {p.text}</li>)}</ul></details>
        {[...new Set(v.map((x) => x.titel))].map((t) => <div key={t}><h4>{t}</h4>{v.filter((x) => x.titel === t).map((x) => <Vorlage key={x.leistung} v={x} neu={neu} />)}</div>)}
      </details>
    </section>
  );
}

function Vorlage({ v, neu }: { v: Langtextvorlage; neu: () => void }) {
  const [t, setT] = useState(v.text), [fehler, setFehler] = useState('');
  const speichere = async (text: string, geprueft: boolean) => { setFehler(''); try { await dienst.aendereLangtextvorlage(v.leistung, text, geprueft); if (!text.trim()) setT(v.vorgabe); neu(); } catch (e) { setFehler(fehlertext(e)); } };
  return (
    <details className="regelwert vorlage"><summary className="auf">{v.name} <span className={v.geprueft ? 'marke gut' : 'marke warnung'}>{v.geprueft ? 'geprüft' : 'zu prüfen'}</span>{v.text !== v.vorgabe && <> <span className="marke">eigene Fassung</span></>}</summary>
      <div className="formular">
        <textarea aria-label={`Vorlage ${v.name}`} rows={10} value={t} onChange={(e) => setT(e.target.value)} onBlur={() => { if (t.trim() !== v.text) void speichere(t, false); }} />
        {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
        <label className="haken"><input type="checkbox" checked={v.geprueft} onChange={(e) => speichere(t, e.target.checked)} />Fachlich geprüft, gilt für alle LVs</label>
        {v.text !== v.vorgabe && <Knopf art="text" aktion={() => speichere('', false)}>Ursprüngliche Vorlage wiederherstellen</Knopf>}
      </div></details>
  );
}
