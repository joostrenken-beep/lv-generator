import { useState } from 'react';
import { dienst } from '../speicher/client.ts';
import type { Regelwert } from '../speicher/projekt.ts';
import { fehlertext, useDaten } from './hilfen.ts';
import { Hinweis } from './teile.tsx';

export const Regelwerte = () => <Werteliste titel="Werte für die Mengenermittlung" lade={() => dienst.regelwerte()} text="Die Vorgaben sind Annahmen und keiner Norm entnommen. Bitte prüfen Sie jeden Wert und geben Sie ihn frei." />;
export const Preisannahmen = () => <Werteliste titel="Preisannahmen" lade={() => dienst.preisannahmen()} text="Diese Preise gelten nur, wenn Ihre Quell-LVs keinen passenden Preis enthalten. Es sind grobe Schätzungen, keine Marktpreise. Änderungen wirken nach „Neu berechnen“ im LV." />;

function Werteliste({ titel, text, lade }: { titel: string; text: string; lade: () => Promise<Regelwert[]> }) {
  const { wert: w, neu } = useDaten(lade, []);
  if (!w) return null;
  const offen = w.filter((x) => !x.geprueft).length;
  return (
    <section className="karte">
      <h3>{titel}</h3>
      <p>{text}</p>
      <p className="neben">{offen ? `${offen} von ${w.length} Werten fachlich zu prüfen` : 'Alle Werte sind freigegeben.'}</p>
      <details><summary className="auf">Werte ansehen und ändern</summary>{w.map((x) => <Zeile key={x.name} w={x} neu={neu} />)}</details>
    </section>
  );
}

function Zeile({ w, neu }: { w: Regelwert; neu: () => void }) {
  const [t, setT] = useState(w.wert), [fehler, setFehler] = useState('');
  const speichere = async (wert: string, geprueft: boolean) => { setFehler(''); try { await dienst.aendereRegelwert(w.name, wert, geprueft); if (!wert.trim()) setT(w.vorgabe); neu(); } catch (e) { setFehler(fehlertext(e)); } };
  return (
    <div className="regelwert">
      <label>{w.text}{w.einheit && ` (${w.einheit})`}<input value={t} inputMode={w.name === 'tiefenstufen' ? 'text' : 'decimal'} autoComplete="off" onChange={(e) => setT(e.target.value)}
        onBlur={() => { if (t !== w.wert) void speichere(t, false); }} /></label>
      {w.wert !== w.vorgabe && <small>Vorgabe war {w.vorgabe}. Feld leeren stellt sie wieder her.</small>}
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <label className="haken"><input type="checkbox" checked={w.geprueft} onChange={(e) => speichere(t, e.target.checked)} />Fachlich geprüft</label>
    </div>
  );
}
