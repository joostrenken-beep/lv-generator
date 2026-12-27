import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { pruefeZahl, type Spalte } from '../kern/lv/eingabe.ts';
import { type Antwort, type Frage, mitVerfahren, passendeFragen } from '../kern/lv/fragen.ts';
import { type Haltung, HALTUNG_LEER, type Kanalart, PROFILE, schaetze, type Stand, VERFAHREN, type Verfahren, verfahrenVon } from '../kern/lv/stand.ts';
import { alsEingabe, alsText, leseDeutscheZahl } from '../kern/zahl.ts';
import { dienst } from '../speicher/client.ts';
import type { ProjektDetail } from '../speicher/projekt.ts';
import { Ausgabe } from './Ausgabe.tsx';
import { Copilot } from './Copilot.tsx';
import { Entwurf } from './Entwurf.tsx';
import { anzahl, datum, fehlertext, gehe, geld, gibAus, leseDatei, useDaten, zahl } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

const Planbild = lazy(() => import('./Planbild.tsx'));

export function Projekte() {
  const { wert: p, fehler } = useDaten(() => dienst.projektListe(), []);
  const { wert: vorlagen, neu } = useDaten(() => dienst.vorlagen(), []);
  const [name, setName] = useState(''), [vorlage, setVorlage] = useState(''), [f, setF] = useState('');
  if (fehler) return <Hinweis art="fehler">{fehler}</Hinweis>;
  if (!p || !vorlagen) return <p className="laden">Maßnahmen werden geladen …</p>;
  return (
    <>
      <h2>Neues LV erstellen</h2>
      <section className="karte">
        <form className="formular" onSubmit={(e) => e.preventDefault()}>
          <label>Name der Maßnahme<input value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
          {vorlagen.length > 0 && <label>Antworten übernehmen aus<select value={vorlage} onChange={(e) => setVorlage(e.target.value)}><option value="">keiner Vorlage</option>{vorlagen.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}
          {f && <Hinweis art="fehler">{f}</Hinweis>}
          <Knopf art="haupt" aktion={async () => { try { gehe(`/projekt/${await dienst.legeProjektAn(name, vorlage ? Number(vorlage) : null)}`); } catch (e) { setF(fehlertext(e)); } }}>Maßnahme anlegen</Knopf>
        </form>
        {vorlage && <Knopf art="text" aktion={async () => { await dienst.loescheVorlage(Number(vorlage)); setVorlage(''); neu(); }}>Gewählte Vorlage löschen</Knopf>}
      </section>
      {p.length > 0 ? <ul className="lvs">{p.map((x) => <li key={x.id}><a href={`#/projekt/${x.id}`}><span className="titel">{x.name}</span>
        <span className="neben">{anzahl(x.haltungen, 'Haltung', 'Haltungen')}, {x.positionen ? anzahl(x.positionen, 'Position', 'Positionen') : 'noch kein LV'}, geändert {datum(x.geaendertAm)}</span></a></li>)}</ul>
        : <p>Zum Ausprobieren gibt es eine erfundene Maßnahme mit 5 Haltungen, Grundwasser und 10 Anschlüssen.</p>}
      <Knopf aktion={async () => gehe(`/projekt/${await dienst.legeBeispielAn()}`)}>Beispielmaßnahme anlegen</Knopf>
      <Knopf aktion={async () => gehe(`/projekt/${await dienst.legeBeispielAn(true)}`)}>Beispiel mit Sanierung anlegen</Knopf>
    </>
  );
}

export type Setze = (f: () => Promise<ProjektDetail>) => Promise<string | null>;

export function ProjektAnsicht({ id, teil, nr }: { id: number; teil: string; nr: number }) {
  const [d, setD] = useState<ProjektDetail | null>(null), [fehler, setFehler] = useState('');
  const { wert: fragen } = useDaten(() => dienst.fragen(), []);
  useEffect(() => { dienst.projekt(id).then(setD, (e) => setFehler(fehlertext(e))); }, [id]);
  /** Führt eine Änderung aus und übernimmt den neuen Stand. Rückgabe: Fehlertext oder null. */
  const lauf = useRef(0), [nichtGespeichert, setNichtGespeichert] = useState('');
  const setze: Setze = async (f) => {
    const n = ++lauf.current;
    try {
      const x = await f();
      // Nur die Antwort auf die letzte Änderung zählt, sonst springt die Anzeige kurz zurück.
      if (n === lauf.current) setD(x);
      return null;
    } catch (e) {
      if (n === lauf.current) await dienst.projekt(id).then(setD, () => {});
      return fehlertext(e);
    }
  };
  /** Zeigt die Änderung sofort, damit eine schnelle zweite Eingabe auf ihr aufbaut und sie nicht überschreibt. */
  const speichere = (s: Partial<Stand>) => {
    setD((x) => x && { ...x, stand: { ...x.stand, ...s } });
    return setze(() => dienst.speichereStand(id, s)).then((f) => { setNichtGespeichert(f ?? ''); return f; });
  };
  if (fehler) return <><a className="zurueck" href="#/neu">Alle Maßnahmen</a><Hinweis art="fehler">{fehler}</Hinweis></>;
  if (!d || !fragen) return <p className="laden">Maßnahme wird geladen …</p>;
  const zurueck = <div className="zeile"><a className="zurueck" href={teil ? `#/projekt/${id}` : '#/neu'}>{teil ? d.name : 'Alle Maßnahmen'}</a>
    {d.rueckgaengig && <Knopf art="text" aktion={() => setze(() => dienst.macheRueckgaengig(id))}>Rückgängig</Knopf>}</div>;
  return <>{zurueck}{nichtGespeichert && <div className="oben"><Hinweis art="fehler">Die letzte Änderung wurde nicht gespeichert: {nichtGespeichert}</Hinweis></div>}{teil === 'fragen' ? <Fragen d={d} fragen={fragen} nr={nr} speichere={speichere} />
    : teil === 'haltungen' ? <Haltungen d={d} speichere={speichere} />
    : teil === 'plan' ? <Suspense fallback={<p className="laden">Plan wird geladen …</p>}><Planbild d={d} setze={setze} speichere={speichere} /></Suspense>
    : teil === 'ausgabe' ? <Ausgabe d={d} setze={setze} speichere={speichere} />
    : teil === 'copilot' ? <Copilot d={d} setze={setze} />
    : teil === 'lv' ? <Entwurf d={d} setze={setze} speichere={speichere} />
    : <Uebersicht d={d} fragen={fragen} setze={setze} />}</>;
}

const abschnitte = (fragen: Frage[]) => [...new Set(fragen.map((f) => f.abschnitt))];
const saniert = (h: Haltung) => verfahrenVon(h) !== 'Offene Bauweise';
const reparaturen = (h: Haltung) => Number(h.kurzliner ?? 0) + Number(h.manschetten ?? 0) + Number(h.roboter ?? 0);
const luecken = (h: Haltung) => (['laenge', 'dn', 'von', 'bis', ...(saniert(h) ? [] : ['tiefeAnfang', 'tiefeEnde'] as const)] as const).filter((k) => !h[k]).length + (h.verfahren === 'Reparatur' && !reparaturen(h) ? 1 : 0);

function Uebersicht({ d, fragen, setze }: { d: ProjektDetail; fragen: Frage[]; setze: Setze }) {
  const s = d.stand, passend = passendeFragen({ fragen }, mitVerfahren(s.antworten, s.haltungen));
  const [name, setName] = useState(d.name), [vorlage, setVorlage] = useState(''), [meldung, setMeldung] = useState<{ art: 'gut' | 'fehler'; t: string } | null>(null), [frage, setFrage] = useState(false);
  const unvollstaendig = s.haltungen.filter((h) => luecken(h) > 0).length;
  const k = s.lv && schaetze(s.lv.titel);
  return (
    <>
      <h2>{d.name}</h2>
      <section className="karte"><h3>1. Haltungen</h3>
        <p>{s.haltungen.length ? `${anzahl(s.haltungen.length, 'Haltung', 'Haltungen')}${unvollstaendig ? `, ${unvollstaendig} mit fehlenden Angaben` : ', alle Maße vorhanden'}` : 'Tippen Sie den Kanal im Plan an, laden Sie eine Haltungsliste oder tragen Sie die Haltungen von Hand ein.'}</p>
        <div className="reihe"><a className="knopf" href={`#/projekt/${d.id}/plan`}>{d.planName ? 'Plan öffnen' : 'Plan hochladen'}</a><a className="knopf" href={`#/projekt/${d.id}/haltungen`}>Haltungen bearbeiten</a></div>
      </section>
      <section className="karte"><h3>2. Fragen zur Maßnahme</h3>
        {!s.haltungen.some(saniert) && <p className="neben">Fragen zur Sanierung erscheinen, sobald eine Haltung das Verfahren Schlauchliner oder Reparatur hat.</p>}
        <ul className="schritte">{abschnitte(passend).map((a, i) => {
          const f = passend.filter((x) => x.abschnitt === a), n = f.filter((x) => x.id in s.antworten).length;
          return <li key={a}><a href={`#/projekt/${d.id}/fragen/${i}`}><span>{a}</span><span className={n === f.length ? 'marke gut' : 'marke'}>{n} von {f.length}</span></a></li>;
        })}</ul>
      </section>
      <section className="karte"><h3>3. Leistungsverzeichnis</h3>
        {k ? <><p className="grosspreis">{geld(k.summe)} <span className="neben">netto, geschätzt</span></p>{k.angenommen > 0 && <p className="neben">Davon angenommen: {geld(k.summeAngenommen)} in {anzahl(k.angenommen, 'Position', 'Positionen')}.</p>}{(k.ohnePreis > 0 || k.ohneMenge > 0) && <p className="neben">Unvollständig: {anzahl(k.ohnePreis, 'Position', 'Positionen')} ohne Preis, {k.ohneMenge} ohne Menge.</p>}<a className="knopf haupt" href={`#/projekt/${d.id}/lv`}>LV öffnen</a></>
          : <><p>Fragen dürfen offen bleiben. Fehlendes erscheint im LV als offener Punkt.</p>
            <Knopf art="haupt" disabled={!s.haltungen.length} aktion={async () => { const f = await setze(() => dienst.erzeugeLv(d.id)); if (f) setMeldung({ art: 'fehler', t: f }); else gehe(`/projekt/${d.id}/lv`); }}>LV erstellen</Knopf></>}
      </section>
      {k && <section className="karte"><h3>4. Ausgabe</h3><p>GAEB X83, Word und PDF ohne Preise, Excel mit Preisen für den internen Gebrauch.</p><a className="knopf" href={`#/projekt/${d.id}/ausgabe`}>Ausgeben</a></section>}
      {k && <section className="karte"><h3>Texte mit Copilot (freiwillig)</h3><p>Langtexte formulieren, fehlende Leistungen suchen oder Vorbemerkungen anpassen. Sie kopieren den Text selbst, die App sendet nichts.</p><a className="knopf" href={`#/projekt/${d.id}/copilot`}>Copilot-Brücke öffnen</a></section>}
      {meldung && <Hinweis art={meldung.art}>{meldung.t}</Hinweis>}
      <details className="karte"><summary className="auf">Umbenennen, Vorlage, Löschen</summary>
        <div className="formular">
          <label>Name der Maßnahme<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <Knopf aktion={async () => { const f = await setze(async () => { await dienst.benenneProjekt(d.id, name); return dienst.projekt(d.id); }); setMeldung(f ? { art: 'fehler', t: f } : { art: 'gut', t: 'Der Name ist geändert.' }); }}>Umbenennen</Knopf>
          <label>Antworten als Vorlage speichern unter<input value={vorlage} onChange={(e) => setVorlage(e.target.value)} /></label>
          <Knopf aktion={async () => { try { await dienst.speichereVorlage(d.id, vorlage); setMeldung({ art: 'gut', t: 'Die Vorlage ist gespeichert.' }); } catch (e) { setMeldung({ art: 'fehler', t: fehlertext(e) }); } }}>Vorlage speichern</Knopf>
          {frage ? <Hinweis art="warnung"><p>Maßnahme mit Haltungen, Plan und LV endgültig löschen?</p><div className="reihe"><Knopf art="gefahr" aktion={async () => { await dienst.loescheProjekt(d.id); gehe('/neu'); }}>Endgültig löschen</Knopf><Knopf aktion={() => setFrage(false)}>Behalten</Knopf></div></Hinweis>
            : <Knopf art="gefahr" aktion={() => setFrage(true)}>Maßnahme löschen</Knopf>}
        </div></details>
    </>
  );
}

function Fragen({ d, fragen, nr, speichere }: { d: ProjektDetail; fragen: Frage[]; nr: number; speichere: (s: Partial<Stand>) => Promise<string | null> }) {
  const a = d.stand.antworten, passend = passendeFragen({ fragen }, mitVerfahren(a, d.stand.haltungen)), namen = abschnitte(passend), name = namen[nr] ?? namen[0]!;
  const setze = (id: string, w: Antwort | undefined) => { const { [id]: _, ...rest } = a; return speichere({ antworten: w === undefined ? rest : { ...rest, [id]: w } }); };
  const weiter = nr + 1 < namen.length;
  return (
    <>
      <p className="neben">Schritt {nr + 1} von {namen.length}</p>
      <h2>{name}</h2>
      {passend.filter((f) => f.abschnitt === name).map((f) => <Frageblock key={f.id} f={f} w={a[f.id]} setze={(w) => setze(f.id, w)} />)}
      <div className="reihe">{nr > 0 && <a className="knopf" href={`#/projekt/${d.id}/fragen/${nr - 1}`}>Zurück</a>}
        <a className="knopf haupt" href={weiter ? `#/projekt/${d.id}/fragen/${nr + 1}` : `#/projekt/${d.id}`}>{weiter ? `Weiter: ${namen[nr + 1]}` : 'Fertig'}</a></div>
    </>
  );
}

function Frageblock({ f, w, setze }: { f: Frage; w: Antwort | undefined; setze: (w: Antwort | undefined) => Promise<unknown> }) {
  const liste = Array.isArray(w) ? w : [];
  return (
    <fieldset className="karte frage"><legend>{f.text}</legend>
      {f.hilfe && <small>{f.hilfe}</small>}
      {(f.typ === 'text' || f.typ === 'zahl') && <Eingabe name={f.text} zahl={f.typ === 'zahl'} einheit={f.einheit} pruefe={(t) => (f.einheit === '%' && Number(alsText(leseDeutscheZahl(t))) > 100 ? 'Mehr als 100 % ist nicht möglich' : null)} wert={typeof w === 'string' ? w : ''} setze={(x) => setze(x || undefined)} />}
      {(f.typ === 'auswahl' || f.typ === 'mehrfach') && <div className="optionen">
        {f.optionen.map((o) => <label key={o}><input type={f.typ === 'auswahl' ? 'radio' : 'checkbox'} name={f.id} checked={f.typ === 'auswahl' ? w === o : liste.includes(o)}
          onChange={(e) => setze(f.typ === 'auswahl' ? o : e.target.checked ? [...liste, o] : liste.filter((x) => x !== o))} />{o}</label>)}
        {f.typ === 'mehrfach' && <label><input type="checkbox" checked={Array.isArray(w) && w.length === 0} onChange={(e) => setze(e.target.checked ? [] : undefined)} />nichts davon</label>}
      </div>}
      <div className="optionen"><label className="unbekannt"><input type="checkbox" checked={w === null} onChange={(e) => setze(e.target.checked ? null : undefined)} />noch unbekannt{f.annahme !== null && ` (angenommen wird ${f.annahme.replace('.', ',')}${f.einheit && ` ${f.einheit}`})`}</label></div>
    </fieldset>
  );
}

/** Eingabefeld, das beim Verlassen prüft und speichert. */
export function Eingabe({ name, wert, setze, zahl: istZahl, einheit = '', label, ab0 = true, pruefe }: { name: string; wert: string; setze: (w: string) => unknown; zahl?: boolean; einheit?: string; label?: string; ab0?: boolean; /** Fehlertext oder null */ pruefe?: (t: string) => string | null }) {
  const anzeige = istZahl ? alsEingabe(wert || null) : wert;
  const [t, setT] = useState(anzeige), [fehler, setFehler] = useState('');
  useEffect(() => { setT(anzeige); setFehler(''); }, [anzeige]);
  const fertig = () => {
    if (t === anzeige) return setFehler('');
    if (!istZahl || !t.trim()) { setFehler(''); void setze(t.trim()); return; }
    const z = leseDeutscheZahl(t);
    if (!z || (ab0 && z.lt(0))) return setFehler(`„${t}“ ist keine gültige Zahl (Schreibweise 45,50). Der Wert ist nicht gespeichert.`);
    const f = pruefe?.(t);
    if (f) return setFehler(`${f}. Der Wert ist nicht gespeichert.`);
    setFehler('');
    void setze(alsText(z)!);
  };
  const feld = <input aria-label={label ? undefined : name} aria-invalid={!!fehler} inputMode={istZahl ? 'decimal' : undefined} autoComplete="off" value={t} onChange={(e) => setT(e.target.value)} onBlur={fertig} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
  return <>{label ? <label>{label}{feld}</label> : einheit ? <span className="miteinheit">{feld}<span>{einheit}</span></span> : feld}{fehler && <Hinweis art="fehler">{fehler}</Hinweis>}</>;
}

const spalte = (s: Spalte) => (t: string) => { const e = pruefeZahl(s, t); return 'fehler' in e ? e.fehler : null; };
const WERKSTOFFE = ['Steinzeug', 'Beton', 'Stahlbeton', 'Polymerbeton', 'PVC-U', 'PP', 'PE', 'GFK', 'Duktiler Guss'];

function Haltungen({ d, speichere }: { d: ProjektDetail; speichere: (s: Partial<Stand>) => Promise<string | null> }) {
  const h = d.stand.haltungen, [meldung, setMeldung] = useState<{ art: 'gut' | 'fehler'; t: string } | null>(null), [offen, setOffen] = useState('');
  const setze = (haltungen: Haltung[]) => speichere({ haltungen });
  const aendere = (id: string, n: Partial<Haltung>) => setze(h.map((x) => (x.id === id ? { ...x, ...n } : x)));
  return (
    <>
      <h2>Haltungen</h2>
      {meldung && <Hinweis art={meldung.art}>{meldung.t}</Hinweis>}
      {h.length > 1 && <details className="karte"><summary className="auf">Angabe für alle Haltungen eintragen</summary><div className="formular">
        <label>Verfahren für alle<select value="" onChange={(e) => setze(h.map((y) => ({ ...y, verfahren: e.target.value as Verfahren })))}><option value="">Bitte wählen</option>{VERFAHREN.map((v) => <option key={v}>{v}</option>)}</select></label>
        <Eingabe name="DN alle" label="Nennweite für alle (mm)" zahl pruefe={spalte('dn')} wert="" setze={(x) => x && setze(h.map((y) => ({ ...y, dn: x })))} />
        <label>Werkstoff für alle<select value="" onChange={(e) => setze(h.map((y) => ({ ...y, werkstoff: e.target.value })))}><option value="">Bitte wählen</option>{WERKSTOFFE.map((w) => <option key={w}>{w}</option>)}</select></label>
        <label>Kanalart für alle<select value="" onChange={(e) => setze(h.map((y) => ({ ...y, kanal: e.target.value as Kanalart })))}><option value="">Bitte wählen</option><option>Schmutzwasser</option><option>Regenwasser</option></select></label>
      </div></details>}
      {h.map((x) => (
        <details className="pdfpos" key={x.id} open={offen === x.id} onToggle={(e) => { if (e.currentTarget.open) setOffen(x.id); else if (offen === x.id) setOffen(''); }}>
          <summary><span className="titel">{x.von || '?'} bis {x.bis || '?'}</span>
            <span className="neben">{x.laenge ? `${zahl(x.laenge)} m` : 'Länge fehlt'}, {x.dn ? `DN ${x.dn}` : 'DN fehlt'}, {saniert(x) ? `${verfahrenVon(x)}${reparaturen(x) ? `, ${anzahl(reparaturen(x), 'Reparatur', 'Reparaturen')}` : ''}` : x.tiefeAnfang && x.tiefeEnde ? `Tiefe ${zahl(x.tiefeAnfang)} bis ${zahl(x.tiefeEnde)} m` : 'Tiefe fehlt'}{x.anschluesse && `, ${anzahl(Number(x.anschluesse), 'Anschluss', 'Anschlüsse')}`}</span>
            {luecken(x) > 0 && <span className="marke warnung">Angaben fehlen</span>}</summary>
          <div className="formular">
            <label>Verfahren<select value={verfahrenVon(x)} onChange={(e) => aendere(x.id, { verfahren: e.target.value as Verfahren })}>{VERFAHREN.map((v) => <option key={v}>{v}</option>)}</select></label>
            <div className="paar"><Eingabe name="von" label="Von Schacht" wert={x.von} setze={(w) => aendere(x.id, { von: w })} /><Eingabe name="bis" label="Bis Schacht" wert={x.bis} setze={(w) => aendere(x.id, { bis: w })} /></div>
            <div className="paar"><Eingabe name="l" label="Länge (m)" zahl pruefe={spalte('laenge')} wert={x.laenge} setze={(w) => aendere(x.id, { laenge: w })} /><Eingabe name="dn" label={x.profil && x.profil !== 'Kreisprofil' ? 'Breite (mm)' : 'Nennweite (mm)'} zahl pruefe={spalte('dn')} wert={x.dn} setze={(w) => aendere(x.id, { dn: w })} /></div>
            {!saniert(x) && <div className="paar"><Eingabe name="ta" label="Tiefe Anfang (m)" zahl pruefe={spalte('tiefeAnfang')} wert={x.tiefeAnfang} setze={(w) => aendere(x.id, { tiefeAnfang: w })} /><Eingabe name="te" label="Tiefe Ende (m)" zahl pruefe={spalte('tiefeEnde')} wert={x.tiefeEnde} setze={(w) => aendere(x.id, { tiefeEnde: w })} /></div>}
            <Eingabe name="an" label="Anzahl Anschlüsse" zahl pruefe={spalte('anschluesse')} wert={x.anschluesse} setze={(w) => aendere(x.id, { anschluesse: w })} />
            {saniert(x) && <Sanierung x={x} aendere={(n) => aendere(x.id, n)} />}
            <label>{saniert(x) ? 'Werkstoff des Altrohrs' : 'Werkstoff'}<select value={x.werkstoff} onChange={(e) => aendere(x.id, { werkstoff: e.target.value })}><option value="">noch unbekannt</option>{[...new Set([...WERKSTOFFE, x.werkstoff])].filter(Boolean).map((w) => <option key={w}>{w}</option>)}</select></label>
            <label>Kanalart<select value={x.kanal} onChange={(e) => aendere(x.id, { kanal: e.target.value as Kanalart })}><option value="">noch unbekannt</option><option>Schmutzwasser</option><option>Regenwasser</option></select></label>
            <Knopf art="gefahr" aktion={() => setze(h.filter((y) => y.id !== x.id))}>Haltung entfernen</Knopf>
          </div>
        </details>
      ))}
      <Knopf art={h.length ? 'normal' : 'haupt'} aktion={async () => {
        const id = crypto.randomUUID(), l = h.at(-1);
        // Die nächste Haltung beginnt meist dort, wo die letzte endet.
        await setze([...h, { ...HALTUNG_LEER, id, von: l?.bis ?? '', dn: l?.dn ?? '', werkstoff: l?.werkstoff ?? '', kanal: l?.kanal ?? '', tiefeAnfang: l?.tiefeEnde ?? '', ...(l?.verfahren && { verfahren: l.verfahren }), ...(l?.profil && { profil: l.profil }) }]);
        setOffen(id);
      }}>Haltung hinzufügen</Knopf>
      <section className="karte"><h3>Haltungsliste laden</h3>
        <p>CSV oder Excel (.xlsx) mit den Spalten Von, Bis und Länge. Weitere Spalten stehen in der Vorlage.</p>
        <label className="dateiwahl"><input type="file" onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          try {
            const neu = await dienst.liesHaltungsliste((await leseDatei(f)).bytes);
            await setze([...h, ...neu.map((x) => ({ ...x, id: crypto.randomUUID() }))]);
            setMeldung({ art: 'gut', t: `${anzahl(neu.length, 'Haltung', 'Haltungen')} hinzugefügt.` });
          } catch (x) { setMeldung({ art: 'fehler', t: fehlertext(x) }); }
        }} /><span className="knopf">Datei auswählen</span></label>
        <Knopf art="text" aktion={() => gibAus('Haltungsliste_Vorlage.csv', new TextEncoder().encode(VORLAGE), 'text/csv')}>Vorlage speichern</Knopf></section>
      <a className="knopf haupt" href={`#/projekt/${d.id}`}>Fertig</a>
    </>
  );
}
function Sanierung({ x, aendere }: { x: Haltung; aendere: (n: Partial<Haltung>) => unknown }) {
  const zahlfeld = (k: 'kurzliner' | 'manschetten' | 'roboter' | 'stillgelegt', label: string) => <Eingabe name={k} label={label} zahl pruefe={spalte(k)} wert={x[k] ?? ''} setze={(w) => aendere({ [k]: w })} />;
  return <>
    {x.verfahren === 'Schlauchliner' && zahlfeld('stillgelegt', 'Davon stillgelegte Anschlüsse')}
    <label>Profil<select value={x.profil ?? 'Kreisprofil'} onChange={(e) => aendere({ profil: e.target.value })}>{PROFILE.map((p) => <option key={p}>{p}</option>)}</select></label>
    <Eingabe name="schaden" label="Schadensbild" wert={x.schaden ?? ''} setze={(w) => aendere({ schaden: w })} />
    <div className="paar">{zahlfeld('kurzliner', 'Anzahl Kurzliner')}{zahlfeld('manschetten', 'Anzahl Manschetten')}</div>
    {zahlfeld('roboter', 'Anzahl Roboterreparaturen')}
  </>;
}
const VORLAGE = '\uFEFFKanalart;Von;Bis;Länge;DN;Werkstoff;Tiefe Anfang;Tiefe Ende;Anschlüsse;Verfahren;Profil;Schadensbild;Stillgelegt;Kurzliner;Manschetten;Roboter\r\nSchmutzwasser;S1;S2;45,50;250;Steinzeug;2,40;2,60;3;Offene Bauweise;;;;;;\r\nSchmutzwasser;S2;S3;52,00;300;Beton;;;4;Schlauchliner;Kreis;Längsrisse;1;;;\r\n';
