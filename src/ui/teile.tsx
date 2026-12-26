import { type ReactNode, useState } from 'react';
import type { Metadaten } from '../speicher/dienst.ts';
import type { Meldung, Schwere } from '../kern/typen.ts';
import { anzahl, fehlertext, PREISART } from './hilfen.ts';

export const Hinweis = ({ art = 'info', children }: { art?: 'info' | 'fehler' | 'warnung' | 'gut'; children: ReactNode }) =>
  <div className={`hinweis ${art}`} role={art === 'fehler' ? 'alert' : undefined}>{children}</div>;

export function Knopf({ aktion, children, art = 'normal', disabled }: { aktion: () => unknown; children: ReactNode; art?: 'normal' | 'haupt' | 'gefahr' | 'text'; disabled?: boolean }) {
  const [laeuft, setLaeuft] = useState(false);
  return (
    <button type="button" className={`knopf ${art}`} disabled={disabled || laeuft} aria-busy={laeuft}
      onClick={async () => { setLaeuft(true); try { await aktion(); } finally { setLaeuft(false); } }}>{children}</button>
  );
}

const SCHWERE: Record<Schwere, [string, string]> = { fehler: ['Fehler', 'Fehler'], warnung: ['Warnung', 'Warnungen'], hinweis: ['Hinweis', 'Hinweise'] };
const ZEIGE = 50;

export function Meldungen({ liste }: { liste: Meldung[] }) {
  if (liste.length === 0) return <Hinweis art="gut">Keine Auffälligkeiten gefunden.</Hinweis>;
  return (
    <div className="meldungen">
      {(['fehler', 'warnung', 'hinweis'] as const).map((s) => {
        const m = liste.filter((x) => x.schwere === s);
        if (!m.length) return null;
        return (
          <details key={s} className={`m-${s}`} open={s === 'fehler' || m.length <= 3}>
            <summary>{anzahl(m.length, ...SCHWERE[s])}</summary>
            <ul>{m.slice(0, ZEIGE).map((x, i) => <li key={i}>{x.oz && <b className="oz">{x.oz}</b>} {x.text}</li>)}
              {m.length > ZEIGE && <li>… und {m.length - ZEIGE} weitere gleicher Einstufung.</li>}</ul>
          </details>
        );
      })}
    </div>
  );
}

const MASSNAHMEN = ['Kanalbau offene Bauweise', 'Kanalsanierung', 'Kanalbau und Kanalsanierung'];
const VERGABE = ['Öffentliche Ausschreibung', 'Beschränkte Ausschreibung mit Teilnahmewettbewerb', 'Beschränkte Ausschreibung ohne Teilnahmewettbewerb', 'Freihändige Vergabe', 'Offenes Verfahren', 'Nichtoffenes Verfahren', 'Verhandlungsverfahren', 'Direktauftrag'];

export function MetadatenFormular({ start, projekte, ohnePreise, text, speichere }: {
  start: Metadaten; projekte: string[]; ohnePreise: boolean; text: string; speichere: (m: Metadaten) => Promise<void>;
}) {
  const [m, setM] = useState(start);
  const [fehler, setFehler] = useState('');
  const feld = (k: keyof Metadaten) => ({ value: m[k], onChange: (e: { target: { value: string } }) => setM({ ...m, [k]: e.target.value }) });
  const [jahr = '', mon = ''] = m.preisstand.split('-');
  const aktJahr = new Date().getFullYear();
  const setzeStand = (j: string, mo: string) => setM({ ...m, preisstand: j || mo ? `${j}-${mo}` : '' });
  return (
    <form className="formular" onSubmit={(e) => e.preventDefault()}>
      <label>Projektname<input {...feld('projekt')} list="projekte" required autoComplete="off" /></label>
      <datalist id="projekte">{projekte.map((p) => <option key={p} value={p} />)}</datalist>
      <small>Angebote und Auftrag derselben Maßnahme brauchen denselben Projektnamen. Je Projekt zählt später ein Preis.</small>
      <label>Bezeichnung des LV<input {...feld('bezeichnung')} required autoComplete="off" /></label>
      <label>Ort<input {...feld('ort')} autoComplete="off" /></label>
      <label>Maßnahmenart<select {...feld('massnahmenart')}><option value="">noch unbekannt</option>{MASSNAHMEN.map((x) => <option key={x}>{x}</option>)}</select></label>
      <fieldset><legend>Preisstand</legend>
        <select aria-label="Monat" value={mon} onChange={(e) => setzeStand(jahr, e.target.value)}><option value="">Monat</option>
          {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((x) => <option key={x}>{x}</option>)}</select>
        <select aria-label="Jahr" value={jahr} onChange={(e) => setzeStand(e.target.value, mon)}><option value="">Jahr</option>
          {Array.from({ length: 30 }, (_, i) => String(aktJahr + 1 - i)).map((x) => <option key={x}>{x}</option>)}</select>
      </fieldset>
      <small>Vorschlag aus dem Datum in der Datei. Bitte prüfen, maßgebend ist der Zeitpunkt der Preisbildung.</small>
      <label>Vergabeart<select {...feld('vergabeart')}><option value="">noch unbekannt</option>{VERGABE.map((x) => <option key={x}>{x}</option>)}</select></label>
      {!ohnePreise && <>
        <label>Preisart<select {...feld('preisart')}>{!m.preisart && <option value="">Bitte wählen</option>}{['angebot', 'auftrag', 'schaetzung'].map((x) => <option key={x} value={x}>{PREISART[x]}</option>)}</select></label>
        <label>Bieter (nur intern)<input {...feld('bieter')} autoComplete="off" /></label>
      </>}
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <Knopf art="haupt" aktion={async () => { setFehler(''); try { await speichere(m); } catch (e) { setFehler(fehlertext(e)); } }}>{text}</Knopf>
    </form>
  );
}

export function Diagnose({ lade }: { lade: () => Promise<string> }) {
  const [t, setT] = useState('');
  const [kopiert, setKopiert] = useState(false);
  if (!t) return <Knopf art="text" aktion={async () => setT(await lade())}>Diagnosebericht anzeigen</Knopf>;
  return (
    <div className="diagnose">
      <p>Der Bericht enthält nur den Aufbau der Datei und Fehlercodes, keine Texte, Preise oder Namen. Bitte vor der Weitergabe selbst durchsehen.</p>
      <pre tabIndex={0}>{t}</pre>
      <Knopf aktion={async () => { await navigator.clipboard.writeText(t); setKopiert(true); }}>{kopiert ? 'Kopiert' : 'In die Zwischenablage kopieren'}</Knopf>
    </div>
  );
}
