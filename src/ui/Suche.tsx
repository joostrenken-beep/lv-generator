import { useEffect, useState } from 'react';
import { POSITIONSART_NAME } from '../kern/typen.ts';
import { dienst } from '../speicher/client.ts';
import type { Fund, Suchergebnis, Suchfilter } from '../speicher/katalog.ts';
import { anzahl, fehlertext, geld, monat, PREISART, useDaten, zahl } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

const LEER: Suchfilter = { text: '', bereich: '', nennweite: '', einheit: '', ab: 0 };
// Bleibt erhalten, wenn man eine Position öffnet und zurückkehrt.
let zuletzt = LEER;

export function FundZeile({ f, zusatz }: { f: Fund; zusatz?: string }) {
  return (
    <a className="fund" href={`#/pos/${f.id}`}>
      <span className="titel">{f.name || 'ohne Kurztext'}</span>
      <span className="zeile"><span className="neben">{f.art === 'zuschlag' ? 'Zuschlag' : `${zahl(f.menge)} ${f.einheit}`}</span>
        <b className="betrag">{f.preisart === 'ohne' ? 'ohne Preis' : f.ep === null ? 'Preis fehlt' : f.art === 'zuschlag' ? `${zahl(f.ep)} %` : geld(f.ep)}</b></span>
      <span className="neben">{f.lv}, OZ {f.oz}{f.preisart !== 'ohne' && `, ${PREISART[f.preisart]} ${monat(f.preisstand)}`}</span>
      {(zusatz || f.gruppe !== null || f.art !== 'normal') && <span className="marken">
        {f.art !== 'normal' && <span className="marke">{POSITIONSART_NAME[f.art]}</span>}
        {f.gruppe !== null && <span className="marke gut">zusammengefasst</span>}
        {zusatz && <span className="marke warnung">{zusatz}</span>}
      </span>}
    </a>
  );
}

export function Suche() {
  const [f, setzeFilter] = useState(zuletzt);
  const [e, setE] = useState<Suchergebnis | null>(null);
  const [fehler, setFehler] = useState('');
  const { wert: w } = useDaten(() => dienst.filterwerte(), []);
  const { wert: v } = useDaten(() => dienst.gruppenVorschlaege(), []);
  const setF = (n: Partial<Suchfilter>) => { zuletzt = { ...f, ...n, ab: 0 }; setzeFilter(zuletzt); };
  useEffect(() => {
    let aktuell = true;
    const t = setTimeout(() => dienst.suche(f).then((x) => aktuell && setE(x), (x) => aktuell && setFehler(fehlertext(x))), 200);
    return () => { aktuell = false; clearTimeout(t); };
  }, [f]);
  if (fehler) return <Hinweis art="fehler">{fehler}</Hinweis>;
  if (!e || !w) return <p className="laden">Positionen werden geladen …</p>;
  const leer = w.bereiche.length === 0 && w.ohneBereich === 0;
  if (leer) return <section className="leer"><h2>Noch keine Positionen vorhanden</h2><p>Lesen Sie zuerst mindestens ein LV ein.</p><a href="#/import">LV einlesen</a></section>;
  const gefiltert = f.text || f.bereich || f.nennweite || f.einheit;
  return (
    <>
      <h2>Positionen suchen</h2>
      {!!v?.anzahl && <p><a href="#/gruppen">{anzahl(v.anzahl, 'Vorschlag', 'Vorschläge')} zum Zusammenfassen gleicher Leistungen prüfen</a></p>}
      <div className="formular" role="search">
        <label>Suchbegriff<input type="search" value={f.text} placeholder="z. B. Steinzeug DN 250" autoComplete="off" enterKeyHint="search" onChange={(x) => setF({ text: x.target.value })} /></label>
        <label>Leistungsbereich<select value={f.bereich} onChange={(x) => setF({ bereich: x.target.value })}><option value="">alle</option>
          {w.bereiche.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.n})</option>)}{w.ohneBereich > 0 && <option value="-">ohne Zuordnung ({w.ohneBereich})</option>}</select></label>
        <div className="paar">
          <label>Nennweite<select value={f.nennweite} onChange={(x) => setF({ nennweite: x.target.value })}><option value="">alle</option>{w.nennweiten.map((n) => <option key={n}>{n}</option>)}</select></label>
          <label>Einheit<select value={f.einheit} onChange={(x) => setF({ einheit: x.target.value })}><option value="">alle</option>{w.einheiten.map((n) => <option key={n}>{n}</option>)}</select></label>
        </div>
      </div>
      <div className="zeile"><p role="status">{anzahl(e.anzahl, 'Position', 'Positionen')}</p>{gefiltert && <Knopf art="text" aktion={() => setF(LEER)}>Filter zurücksetzen</Knopf>}</div>
      {e.anzahl === 0 && <Hinweis>Keine Position gefunden. Versuchen Sie einen kürzeren Begriff oder setzen Sie die Filter zurück.</Hinweis>}
      {e.funde.map((x) => <FundZeile key={x.id} f={x} />)}
      {e.funde.length < e.anzahl && <Knopf aktion={async () => { const m = await dienst.suche({ ...f, ab: e.funde.length }); setE({ anzahl: m.anzahl, funde: [...e.funde, ...m.funde] }); }}>Weitere anzeigen</Knopf>}
    </>
  );
}

export function Gruppen() {
  const { wert: v, fehler, neu } = useDaten(() => dienst.gruppenVorschlaege(), []);
  if (fehler) return <Hinweis art="fehler">{fehler}</Hinweis>;
  if (!v) return <p className="laden">Vorschläge werden gebildet …</p>;
  return (
    <>
      <a className="zurueck" href="#/suche">Zur Suche</a>
      <h2>Gleiche Leistungen zusammenfassen</h2>
      <p>Aus zusammengefassten Positionen bildet die App den Medianpreis. Ohne Ihre Bestätigung wird nichts zusammengefasst. Positionen mit anderer Einheit, Nennweite oder Tiefenstufe schlägt die App nie gemeinsam vor.</p>
      {v.anzahl === 0 ? <Hinweis art="gut">Keine offenen Vorschläge.</Hinweis> : <p className="neben">{anzahl(v.anzahl, 'offener Vorschlag', 'offene Vorschläge')}{v.anzahl > v.liste.length && `, die ersten ${v.liste.length} werden gezeigt`}</p>}
      {v.liste.map((x) => <Vorschlag key={x.positionen.map((p) => p.id).join()} ids={x.positionen} name={x.name} gruppe={x.gruppe} fertig={neu} />)}
    </>
  );
}

function Vorschlag({ ids, name: start, gruppe, fertig }: { ids: Fund[]; name: string; gruppe: number | null; fertig: () => void }) {
  const [an, setAn] = useState(() => new Set(ids.map((p) => p.id)));
  const [name, setName] = useState(start);
  const [fehler, setFehler] = useState('');
  return (
    <section className="karte">
      {gruppe === null ? <label>Name der Leistung<input value={name} onChange={(e) => setName(e.target.value)} /></label> : <h3>Ergänzung zu „{start}“</h3>}
      {ids.map((p) => (
        <div className="auswahl" key={p.id}>
          <input type="checkbox" aria-label={`${p.name}, OZ ${p.oz}, ${p.lv}`} checked={an.has(p.id)} disabled={p.gruppe !== null}
            onChange={(e) => { const n = new Set(an); if (e.target.checked) n.add(p.id); else n.delete(p.id); setAn(n); }} />
          <FundZeile f={p} />
        </div>
      ))}
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <div className="reihe">
        <Knopf art="haupt" disabled={an.size < 2} aktion={async () => {
          try {
            // Abgewählte Positionen gelten als bewusst verschieden.
            const ja = ids.filter((p) => an.has(p.id)), nein = ids.filter((p) => !an.has(p.id));
            await dienst.fasseZusammen(ja.map((p) => p.id), name);
            for (const n of nein) for (const j of ja) await dienst.lehneAb([n.id, j.id]);
            fertig();
          } catch (e) { setFehler(fehlertext(e)); }
        }}>Zusammenfassen</Knopf>
        <Knopf aktion={async () => { await dienst.lehneAb(ids.map((p) => p.id)); fertig(); }}>Nicht gleich</Knopf>
      </div>
    </section>
  );
}
