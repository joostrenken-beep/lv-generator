import { useState } from 'react';
import { dienst } from '../speicher/client.ts';
import { fehlertext, useDaten } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

function Namensliste({ titel, text, feld }: { titel: string; text: string; feld: 'produkte' | 'begriffe' }) {
  const { wert: e, neu } = useDaten(() => dienst.pruefeinstellungen(), []);
  const [t, setT] = useState<string | null>(null), [fehler, setFehler] = useState('');
  if (!e) return null;
  const alt = e[feld].join('\n');
  return (
    <section className="karte"><h3>{titel}</h3><p>{text}</p>
      <label>Ein Eintrag je Zeile<textarea rows={4} value={t ?? alt} autoComplete="off" onChange={(x) => setT(x.target.value)}
        onBlur={async () => { if (t === null || t === alt) return; setFehler(''); try { await dienst.aenderePruefeinstellungen({ [feld]: t.split('\n') }); setT(null); neu(); } catch (x) { setFehler(fehlertext(x)); } }} /></label>
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}</section>
  );
}
export const Produktnamen = () => <Namensliste feld="produkte" titel="Produkt- und Herstellernamen" text="Der Prüfbericht meldet diese Namen in Ausschreibungstexten. Die Liste ist anfangs leer und liegt nur auf diesem Gerät. Fabrikate, die Bieter in Ihren Quell-LVs eingetragen haben, prüft die App von selbst." />;
export const Copilotbegriffe = () => <Namensliste feld="begriffe" titel="Zusätzlich vor Copilot verbergen" text="Zum Beispiel Personen, Straßen oder Ortsteile. Diese Begriffe ersetzt die App in jedem Text für Copilot durch Platzhalter." />;

export function Normverweise() {
  const { wert: e, neu } = useDaten(() => dienst.pruefeinstellungen(), []);
  if (!e) return null;
  const liste = Object.entries(e.normen).sort(([a], [b]) => a.localeCompare(b));
  return (
    <section className="karte"><h3>Normverweise</h3>
      <p>Jeder Normverweis in Ihren Texten gilt als fachlich zu prüfen, bis Sie ihn im Prüfbericht freigeben. Die App kennt keine gültigen Ausgabestände.</p>
      {liste.length ? liste.map(([n, s]) => <div className="befund" key={n}><p><b>{n}</b> <span className={s === 'frei' ? 'marke gut' : 'marke fehler'}>{s === 'frei' ? 'freigegeben' : 'veraltet'}</span></p>
        <Knopf art="text" aktion={async () => { await dienst.setzeNorm(n, null); neu(); }}>Zurücksetzen auf „fachlich zu prüfen“</Knopf></div>) : <p className="neben">Noch keine Norm beurteilt.</p>}</section>
  );
}
