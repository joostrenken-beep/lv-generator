import { useState } from 'react';
import { alsText, leseDeutscheZahl } from '../kern/zahl.ts';
import { dienst } from '../speicher/client.ts';
import type { KatalogDetail, Preisbild } from '../speicher/katalog.ts';
import { anzahl, fehlertext, geld, monat, PREISART, useDaten, zahl } from './hilfen.ts';
import { FundZeile } from './Suche.tsx';
import { Hinweis, Knopf } from './teile.tsx';

const quartal = (q: string) => `${q.slice(6)}. Quartal ${q.slice(0, 4)}`;
const MERKMALE = ['Nennweite', 'Tiefenstufe', 'Werkstoff', 'Bodenangabe', 'Verbauart', 'Belagsart', 'Linerart', 'Wanddicke'];

export function Katalogposition({ id }: { id: number }) {
  const [menge, setMenge] = useState('');
  const m = alsText(leseDeutscheZahl(menge));
  const { wert: d, fehler, neu } = useDaten(() => dienst.katalogDetail(id, m), [id, m]);
  if (fehler) return <><a className="zurueck" href="#/suche">Zur Suche</a><Hinweis art="fehler">{fehler}</Hinweis></>;
  if (!d) return <p className="laden">Position wird geladen …</p>;
  const p = d.position;
  return (
    <>
      <a className="zurueck" href="#/suche">Zur Suche</a>
      <h2>{p.name || 'ohne Kurztext'}</h2>
      <p className="neben">{p.bereich || 'ohne Leistungsbereich'}</p>
      {d.preise && <Preise b={d.preise} einheit={p.einheit} gruppiert={!!d.gruppe} menge={menge} setMenge={setMenge} />}
      <Zusammenfassung d={d} neu={neu} />
      <section className="karte">
        <h3>Quelle</h3>
        <dl>
          <dt>LV</dt><dd><a href={`#/lv/${p.lvId}`}>{p.lv}</a></dd>
          <dt>Projekt</dt><dd>{p.projekt}</dd>
          <dt>OZ</dt><dd>{p.oz}{p.seite && `, PDF-Seite ${p.seite}`}</dd>
          <dt>Titel</dt><dd>{p.pfad.join(' › ')}</dd>
          <dt>Menge</dt><dd>{zahl(p.menge)} {p.einheit}</dd>
          {p.preisart !== 'ohne' && <><dt>Einheitspreis</dt><dd>{p.art === 'zuschlag' ? `${zahl(p.ep)} %` : geld(p.ep)}</dd><dt>Preisstand</dt><dd>{PREISART[p.preisart]}, {monat(p.preisstand)}</dd></>}
          {p.bieter && <><dt>Bieter (intern)</dt><dd>{p.bieter}</dd></>}
        </dl>
        <details><summary className="auf">Langtext</summary><p className="langtext">{p.langtext || 'Kein Langtext vorhanden.'}</p></details>
      </section>
      <Merkmalsfelder key={JSON.stringify([p.bereich, d.merkmale])} d={d} neu={neu} />
    </>
  );
}

function Preise({ b, einheit, gruppiert, menge, setMenge }: { b: Preisbild; einheit: string; gruppiert: boolean; menge: string; setMenge: (s: string) => void }) {
  const [auf, setAuf] = useState(false);
  if (b.median === null) return <Hinweis art="warnung">Kein Marktpreis vorhanden.{b.zeilen.length > 0 && ' Eigene Schätzungen gehen nicht in den Median ein.'} Das Preisfeld bleibt später leer und wird als Lücke gemeldet.</Hinweis>;
  return (
    <section className="karte">
      <h3>Preisvorschlag</h3>
      <p className="grosspreis">{geld(b.median)} <span className="neben">je {einheit}, netto</span></p>
      <p className="neben">Median aus {b.medianart === 'projekt' ? anzahl(b.anzahlWerte, 'Projekt', 'Projekten') : anzahl(b.anzahlWerte, 'Preis', 'Preisen')}{b.reihe ? `, hochgerechnet mit „${b.reihe}“` : ', ohne Hochrechnung'}{!gruppiert && '. Nur diese Position, noch nicht mit anderen zusammengefasst'}.</p>
      {b.warnungen.map((w) => <Hinweis key={w} art="warnung">{w}</Hinweis>)}
      <dl>
        <dt>Preise</dt><dd>{b.anzahlPreise}</dd>
        <dt>Kleinster</dt><dd className="betrag">{geld(b.min)}</dd>
        <dt>Größter</dt><dd className="betrag">{geld(b.max)}</dd>
        {b.juengster && <><dt>Jüngster ({monat(b.juengster.preisstand)})</dt><dd className="betrag">{geld(b.juengster.ep)}</dd></>}
      </dl>
      {b.juengster && b.reihe && <small>Kleinster und größter Preis sind hochgerechnet, der jüngste ist der Originalpreis.</small>}
      <label>Ihre Menge zum Vergleich ({einheit})<input inputMode="decimal" value={menge} onChange={(e) => setMenge(e.target.value)} placeholder="z. B. 120,5" /></label>
      <details open={auf} onToggle={(e) => setAuf(e.currentTarget.open)}><summary className="auf">Rechenweg und Einzelpreise</summary>
        <ul className="preise">{b.zeilen.map((z) => (
          <li key={z.id} className={z.zaehlt ? '' : 'blass'}>
            <span className="zeile"><a href={`#/pos/${z.id}`}>{z.projekt}</a><b className="betrag">{geld(z.wert)}</b></span>
            <span className="neben">{PREISART[z.preisart]} {monat(z.preisstand)}, {zahl(z.menge)} {einheit}. {geld(z.ep)}{z.faktor && ` × ${z.faktor.replace('.', ',')} (${quartal(z.von)} auf ${quartal(z.nach)})`}</span>
            {(!z.zaehlt || z.ausreisser) && <span className="marken">{!z.zaehlt && <span className="marke">{z.preisart === 'schaetzung' ? 'Schätzung, zählt nicht' : 'Auftrag desselben Projekts gilt'}</span>}{z.ausreisser && <span className="marke warnung">auffällig</span>}</span>}
          </li>))}</ul>
      </details>
    </section>
  );
}

function Zusammenfassung({ d, neu }: { d: KatalogDetail; neu: () => void }) {
  const [fehler, setFehler] = useState('');
  const tue = (f: () => Promise<unknown>) => async () => { setFehler(''); try { await f(); neu(); } catch (e) { setFehler(fehlertext(e)); } };
  return (
    <>
      {d.gruppe && <section className="karte">
        <h3>Zusammengefasst als „{d.gruppe.name}“</h3>
        {d.gruppe.mitglieder.map((m) => <div key={m.id}><FundZeile f={{ ...m, gruppe: null }} /><Knopf art="text" aktion={tue(() => dienst.loeseAusGruppe(m.id))}>Herausnehmen</Knopf></div>)}
      </section>}
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      {d.aehnliche.length > 0 && d.position.art !== 'zuschlag' && <details className="karte"><summary className="auf">{anzahl(d.aehnliche.length, 'ähnliche Position', 'ähnliche Positionen')}</summary>
        {d.aehnliche.map((a) => <div key={a.id}><FundZeile f={a} {...(a.unterschiede.length && { zusatz: a.unterschiede.join(', ') })} />
          {a.gleicheEinheit && !(d.gruppe && a.gruppe !== null) && <Knopf art="text" aktion={tue(() => dienst.fasseZusammen([d.position.id, a.id], d.position.name))}>{a.unterschiede.length ? 'Trotz Unterschied zusammenfassen' : 'Zusammenfassen'}</Knopf>}</div>)}
      </details>}
    </>
  );
}

function Merkmalsfelder({ d, neu }: { d: KatalogDetail; neu: () => void }) {
  const [bereich, setBereich] = useState(d.position.bereich);
  const [m, setM] = useState(d.merkmale);
  const [ok, setOk] = useState(false);
  const { wert: e } = useDaten(() => dienst.preiseinstellung(), []);
  const hand = (k: string) => d.hand.merkmale && k in d.hand.merkmale;
  return (
    <details className="karte"><summary className="auf">Leistungsbereich und Merkmale</summary>
      <p className="neben">Automatisch nach Regeln ermittelt ({e?.regelstatus ?? '…'}). Ihre Änderungen haben Vorrang.</p>
      <div className="formular">
        <label>Leistungsbereich{d.hand.bereich !== undefined && ' (von Hand)'}<select value={bereich} onChange={(x) => setBereich(x.target.value)}><option value="">ohne Zuordnung</option>{e?.bereiche.map((b) => <option key={b}>{b}</option>)}</select></label>
        {MERKMALE.map((k) => <label key={k}>{k}{hand(k) && ' (von Hand)'}<input value={m[k] ?? ''} autoComplete="off" onChange={(x) => setM({ ...m, [k]: x.target.value })} /></label>)}
        <Knopf art="haupt" aktion={async () => { await dienst.aendereEinordnung(d.position.id, bereich, m); setOk(true); neu(); }}>Merkmale speichern</Knopf>
        {ok && <Hinweis art="gut">Gespeichert.</Hinweis>}
      </div>
    </details>
  );
}
