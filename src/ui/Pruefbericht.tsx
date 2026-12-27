import { type Befund, befundSchluessel, THEMEN } from '../kern/ausgabe/pruefung.ts';
import { dienst } from '../speicher/client.ts';
import { Stelle } from './Ausgabe.tsx';
import { anzahl } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

/** Hinweise nach Thema. Jeder lässt sich als geprüft abhaken; das Häkchen gilt nur für genau diesen Befund. */
export function Hinweise({ liste, gesehen, setze, neu }: { liste: Befund[]; gesehen: string[]; setze: (g: string[]) => Promise<unknown>; neu: () => void }) {
  const da = new Set(gesehen), ist = (b: Befund) => da.has(befundSchluessel(b)), offen = liste.filter((b) => !ist(b)).length;
  return (
    <>
      {offen ? <Hinweis art="warnung">{anzahl(offen, 'Hinweis ist', 'Hinweise sind')} noch nicht bestätigt. Hinweise verhindern die Ausgabe nicht.</Hinweis> : <Hinweis art="gut">Alle Hinweise sind bestätigt.</Hinweis>}
      {THEMEN.map((t) => {
        const im = liste.filter((b) => b.thema === t), o = im.filter((b) => !ist(b)).length;
        return im.length > 0 && <details key={t}><summary className="auf zeile thema"><span>{t}</span><span className={o ? 'marke warnung' : 'marke gut'}>{o ? `${o} offen` : 'bestätigt'}</span></summary>
          {im.map((b) => { const k = befundSchluessel(b); return <div className="befund" key={k}>
            <p><Stelle text={b.text} oz={b.oz} /></p>
            {b.norm && <div className="reihe"><Knopf aktion={async () => { await dienst.setzeNorm(b.norm!, 'frei'); neu(); }}>Norm freigeben</Knopf><Knopf aktion={async () => { await dienst.setzeNorm(b.norm!, 'veraltet'); neu(); }}>Als veraltet markieren</Knopf></div>}
            <label className="haken"><input type="checkbox" checked={ist(b)} onChange={(e) => setze(e.target.checked ? [...gesehen, k] : gesehen.filter((x) => x !== k))} />Geprüft und in Ordnung</label></div>; })}</details>;
      })}
    </>
  );
}
