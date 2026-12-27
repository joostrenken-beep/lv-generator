import { useState } from 'react';
import type { Nachweis } from '../kern/lv/berechnung.ts';
import { type HandFeld, type LvEntwurf, type LvPosition, type LvTitel, nummeriere, schaetze, type Stand } from '../kern/lv/stand.ts';
import { Dez, rundeGeld } from '../kern/zahl.ts';
import { dienst } from '../speicher/client.ts';
import type { Suchergebnis } from '../speicher/katalog.ts';
import type { ProjektDetail } from '../speicher/projekt.ts';
import { anzahl, geld, monat, zahl } from './hilfen.ts';
import { Eingabe, type Setze } from './Projekt.tsx';
import { Hinweis, Knopf } from './teile.tsx';

type Speichere = (s: Partial<Stand>) => Promise<string | null>;
const OFFEN = { unbekannt: 'Noch unbekannt', annahme: 'Annahmen', hinweis: 'Hinweise' } as const;

export function Entwurf({ d, setze, speichere }: { d: ProjektDetail; setze: Setze; speichere: Speichere }) {
  const [fehler, setFehler] = useState(''), [ergaenze, setErgaenze] = useState<string | null>(null);
  const lv = d.stand.lv;
  const rechne = async () => setFehler(await setze(() => dienst.erzeugeLv(d.id)) ?? '');
  if (!lv) return <><h2>Leistungsverzeichnis</h2><p>Es ist noch kein LV vorhanden.</p>{fehler && <Hinweis art="fehler">{fehler}</Hinweis>}<Knopf art="haupt" aktion={rechne}>LV erstellen</Knopf></>;
  const k = schaetze(lv.titel);
  const aendere = (titel: LvTitel[], n: Partial<LvEntwurf> = {}) => speichere({ lv: { ...lv, titel, ...n } });
  const verschiebe = (i: number, um: number) => { const t = [...lv.titel], [x] = t.splice(i, 1); t.splice(i + um, 0, x!); return aendere(t); };
  return (
    <>
      <h2>Leistungsverzeichnis</h2>
      <section className="karte">
        <p className="grosspreis">{geld(k.summe)} <span className="neben">netto, geschätzt</span></p>
        {(k.ohnePreis > 0 || k.ohneMenge > 0 || k.neueTexte > 0 || k.angenommen > 0) && <Hinweis art="warnung">
          {k.angenommen > 0 && <p>{anzahl(k.angenommen, 'Preis ist', 'Preise sind')} angenommen, weil die Quell-LVs keinen passenden Marktpreis enthalten. Das betrifft {geld(k.summeAngenommen)} der Summe.</p>}
          {k.ohnePreis + k.ohneMenge > 0 && <p>Die Summe ist unvollständig: {anzahl(k.ohnePreis, 'Position', 'Positionen')} ohne Preis, {k.ohneMenge} ohne Menge.</p>}
          {k.neueTexte > 0 && <p>{anzahl(k.neueTexte, 'neuer Text ist', 'neue Texte sind')} noch zu prüfen.</p>}</Hinweis>}
        <Preisluecken titel={lv.titel} aendere={(p) => aendere(lv.titel.map((t) => ({ ...t, positionen: t.positionen.map((x) => (x.id === p.id ? p : x)) })))} />
        {lv.offen.length > 0 && <details><summary className="auf">{anzahl(lv.offen.length, 'offener Punkt', 'offene Punkte')}</summary>
          {(['unbekannt', 'annahme', 'hinweis'] as const).map((a) => { const x = lv.offen.filter((o) => o.art === a); return x.length > 0 && <div key={a}><b>{OFFEN[a]}</b><ul>{x.map((o) => <li key={o.text}>{o.text}</li>)}</ul></div>; })}</details>}
        {d.veraltet && <Hinweis art="warnung"><p>Angaben oder Regelwerte haben sich seit der Berechnung geändert.</p></Hinweis>}
        {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
        <Knopf art={d.veraltet ? 'haupt' : 'normal'} aktion={rechne}>Neu berechnen</Knopf>
        <p className="neben">Ihre Änderungen an Positionen bleiben erhalten.</p>
        {lv.geloescht.length > 0 && <Knopf art="text" aktion={async () => { await aendere(lv.titel, { geloescht: [] }); await rechne(); }}>{anzahl(lv.geloescht.length, 'gelöschte Position', 'gelöschte Positionen')} zurückholen</Knopf>}
      </section>
      <a className="knopf haupt" href={`#/projekt/${d.id}/ausgabe`}>Ausgeben als X83, Excel, Word, PDF</a>
      {nummeriere(lv.titel).map((t, n, alle) => {
        const i = lv.titel.indexOf(t.titel), { summe, angenommen, ohnePreis } = schaetze([t.titel]);
        const nurPos = (positionen: LvPosition[]) => lv.titel.map((x) => (x === t.titel ? { ...x, positionen } : x));
        return (
          <div key={t.titel.id}>
            {t.los && alle[n - 1]?.los !== t.los && <h3>{t.los}</h3>}
            <details className="gliederung">
              <summary><span className="oz">{t.oz}</span><span className="name">{t.titel.name}</span><span className="betrag">{geld(summe)}</span>{angenommen + ohnePreis > 0 && <span className="marke warnung">{anzahl(angenommen + ohnePreis, 'Preislücke', 'Preislücken')}</span>}</summary>
              <div className="inhalt">
                {t.positionen.map(({ oz, p }, j) => <Position key={p.id} d={d} oz={oz} p={p} setze={setze}
                  aendere={(x) => aendere(nurPos(t.titel.positionen.map((y) => (y.id === p.id ? x : y))))}
                  entferne={() => aendere(nurPos(t.titel.positionen.filter((y) => y.id !== p.id)), p.leistung ? { geloescht: [...lv.geloescht, p.id] } : {})}
                  verschiebe={(um) => { const x = [...t.titel.positionen], [y] = x.splice(j, 1); x.splice(j + um, 0, y!); return aendere(nurPos(x)); }}
                  titel={lv.titel.filter((x) => x.los === t.los)} inTitel={(ziel) => aendere(lv.titel.map((x) => (x === t.titel ? { ...x, positionen: x.positionen.filter((y) => y.id !== p.id) } : x.id === ziel ? { ...x, positionen: [...x.positionen, p] } : x)))}
                  aktuell={t.titel.id} erste={j === 0} letzte={j === t.positionen.length - 1} />)}
                {ergaenze === t.titel.id ? <Ergaenze waehle={async (q) => { setFehler(await setze(() => dienst.ergaenze(d.id, t.titel.id, q)) ?? ''); setErgaenze(null); }} ab={() => setErgaenze(null)} />
                  : <Knopf aktion={() => setErgaenze(t.titel.id)}>Position hinzufügen</Knopf>}
                <details><summary className="auf">Titel bearbeiten</summary><div className="formular">
                  <Eingabe name="Titel" label="Bezeichnung des Titels" wert={t.titel.name} setze={(w) => w && aendere(lv.titel.map((x) => (x === t.titel ? { ...x, name: w } : x)))} />
                  <div className="reihe">
                    <Knopf disabled={lv.titel[i - 1]?.los !== t.los} aktion={() => verschiebe(i, -1)}>Titel nach oben</Knopf>
                    <Knopf disabled={lv.titel[i + 1]?.los !== t.los} aktion={() => verschiebe(i, 1)}>Titel nach unten</Knopf>
                    <Knopf art="gefahr" disabled={t.positionen.length > 0} aktion={() => aendere(lv.titel.filter((x) => x !== t.titel))}>Leeren Titel löschen</Knopf></div>
                </div></details>
              </div>
            </details>
          </div>
        );
      })}
      <Knopf aktion={() => aendere([...lv.titel, { id: `hand-${crypto.randomUUID()}`, los: lv.titel.at(-1)?.los ?? '', name: 'Neuer Titel', positionen: [] }])}>Titel hinzufügen</Knopf>
    </>
  );
}

const mitHand = (p: LvPosition): HandFeld[] => [...new Set([...p.hand, 'ep' as const])];
const mitPreis = (p: LvPosition, w: string): LvPosition => ({ ...p, ep: w || null, preisAnnahme: false, hand: mitHand(p), preisgrund: w ? 'Von Hand eingetragen.' : 'Kein Preis vorhanden.' });
const bestaetigt = (p: LvPosition): LvPosition => ({ ...p, preisAnnahme: false, hand: mitHand(p), preisgrund: 'Angenommener Preis, von Hand bestätigt. Er stammt nicht aus den Quell-LVs.' });

/** Alle Positionen ohne Marktpreis an einer Stelle, direkt änderbar. */
function Preisluecken({ titel, aendere }: { titel: LvTitel[]; aendere: (p: LvPosition) => Promise<unknown> }) {
  const l = nummeriere(titel).flatMap((t) => t.positionen).filter(({ p }) => p.preisAnnahme || p.ep === null);
  if (!l.length) return null;
  return (
    <details><summary className="auf">{anzahl(l.length, 'Preislücke', 'Preislücken')} prüfen</summary>
      {l.map(({ oz, p }) => <div className="regelwert luecke" key={p.id}>
        <p><span className="oz">{oz}</span> <b>{p.kurztext || 'ohne Kurztext'}</b></p>
        <p className="neben">{p.menge === null ? 'Menge fehlt' : `${zahl(p.menge)} ${p.einheit}`}. {p.preisgrund}</p>
        <Eingabe name="EP" label={`${p.preisAnnahme ? 'Angenommener Preis' : 'Preis fehlt'} (€ je ${p.einheit})`} zahl ab0={false} wert={p.ep ?? ''} setze={(w) => aendere(mitPreis(p, w))} />
        {p.preisAnnahme && <Knopf aktion={() => aendere(bestaetigt(p))}>Preis bestätigen</Knopf>}
      </div>)}
    </details>
  );
}

function Ergaenze({ waehle, ab }: { waehle: (q: number | null) => Promise<void>; ab: () => void }) {
  const [t, setT] = useState(''), [e, setE] = useState<Suchergebnis | null>(null);
  const suche = async (text: string) => { setT(text); setE(text.trim().length < 3 ? null : await dienst.suche({ text, bereich: '', nennweite: '', einheit: '', ab: 0 })); };
  return (
    <section className="karte"><h3>Position hinzufügen</h3>
      <label>In den Quell-LVs suchen<input type="search" value={t} autoComplete="off" onChange={(x) => suche(x.target.value)} /></label>
      {e?.anzahl === 0 && <p>Keine Quellposition gefunden.</p>}
      {e?.funde.filter((f) => f.art !== 'zuschlag').slice(0, 10).map((f) => <button type="button" className="fund" key={f.id} onClick={() => waehle(f.id)}><span className="titel">{f.name}</span><span className="neben">{geld(f.ep)} je {f.einheit}, {f.lv}, OZ {f.oz}</span></button>)}
      <div className="reihe"><Knopf aktion={() => waehle(null)}>Leere Position</Knopf><Knopf art="text" aktion={ab}>Abbrechen</Knopf></div>
    </section>
  );
}

function Position({ d, oz, p, setze, aendere, entferne, verschiebe, inTitel, titel, aktuell, erste, letzte }: {
  d: ProjektDetail; oz: string; p: LvPosition; setze: Setze; aendere: (p: LvPosition) => Promise<unknown>; entferne: () => Promise<unknown>; verschiebe: (um: number) => Promise<unknown>;
  inTitel: (id: string) => Promise<unknown>; titel: LvTitel[]; aktuell: string; erste: boolean; letzte: boolean;
}) {
  const [auf, setAuf] = useState(false), [weg, setWeg] = useState<Nachweis[] | null>(null), [fehler, setFehler] = useState('');
  const hand = (f: HandFeld, n: Partial<LvPosition>) => aendere({ ...p, ...n, hand: [...new Set([...p.hand, f])] });
  const gp = p.menge !== null && p.ep !== null ? rundeGeld(new Dez(p.menge).times(p.ep)).toFixed(2) : null;
  return (
    <details className="position" open={auf} onToggle={(e) => { if (e.target === e.currentTarget) setAuf(e.currentTarget.open); }}>
      <summary><span className="oz">{oz}</span><span className="titel">{p.kurztext || 'ohne Kurztext'}</span>
        <span className="zahlen"><span>{p.menge === null ? 'Menge fehlt' : zahl(p.menge)} {p.einheit}</span><span>{p.ep === null ? 'Preis fehlt' : `× ${geld(p.ep)}`}</span><b className="betrag">{geld(gp)}</b></span>
        <span className="marken">{p.neu && !p.textGeprueft && <span className="marke warnung">neu, Text prüfen</span>}{p.kiText && <span className="marke warnung">KI-Text</span>}{p.ep === null && <span className="marke fehler">Preis fehlt</span>}{p.preisAnnahme && <span className="marke warnung">Preis angenommen</span>}{p.menge === null && <span className="marke fehler">Menge fehlt</span>}{p.hand.length > 0 && <span className="marke">von Hand geändert</span>}</span></summary>
      {auf && <div className="formular">
        <p><b>Warum diese Position:</b> {p.grund}</p>
        {p.herkunft ? <p className="neben">Quelle: <a href={`#/pos/${p.herkunft.id}`}>{p.herkunft.lv}, OZ {p.herkunft.oz}</a>, Stand {monat(p.herkunft.preisstand)}, EP {geld(p.herkunft.ep)}</p> : <p className="neben">Keine Quelle in den eingelesenen LVs.</p>}
        <p className="neben">Preis: {p.preisgrund}</p>
        {p.preisAnnahme && <Knopf aktion={() => aendere(bestaetigt(p))}>Angenommenen Preis bestätigen</Knopf>}
        {p.hinweise.length > 0 && <Hinweis art="warnung"><ul className="schlicht">{p.hinweise.map((h) => <li key={h}>{h}</li>)}</ul></Hinweis>}
        {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
        <div className="paar"><Eingabe name="Menge" label={`Menge (${p.einheit})`} zahl wert={p.menge ?? ''} setze={(w) => hand('menge', { menge: w || null, hinweise: p.hinweise.filter((h) => !h.startsWith('Menge fehlt')) })} />
          <Eingabe name="EP" label="Einheitspreis (€)" zahl ab0={false} wert={p.ep ?? ''} setze={(w) => aendere(mitPreis(p, w))} /></div>
        {p.leistung && <details onToggle={async (e) => { if (e.currentTarget.open && !weg) setWeg(await dienst.nachweis(d.id, p.id)); }}><summary className="auf">Rechenweg der Menge</summary>
          {p.hand.includes('menge') && <p>Die Menge ist von Hand geändert. Berechnet war:</p>}
          {weg?.map((n) => <details key={n.ort} className="nachweis"><summary className="zeile"><span>{n.ort}</span><b className="betrag">{n.ergebnis}</b></summary><ul className="schlicht">{n.schritte.map((s) => <li key={s}>{s}</li>)}</ul></details>)}</details>}
        {p.alternativen.length > 0 && <details><summary className="auf">{anzahl(p.alternativen.length, 'Alternative', 'Alternativen')}</summary>
          {p.alternativen.map((a) => <div className="karte" key={a.id}><p className="titel">{a.name}</p><p className="neben">{geld(a.ep)}, {a.lv}, OZ {a.oz}, Stand {monat(a.preisstand)}</p>{a.hinweis && <p className="neben">{a.hinweis}</p>}
            <Knopf aktion={async () => setFehler(await setze(() => dienst.waehleQuelle(d.id, p.id, a.id)) ?? '')}>Diese verwenden</Knopf></div>)}</details>}
        <details><summary className="auf">Texte</summary><div className="formular">
          <Eingabe name="Kurztext" label="Kurztext" wert={p.kurztext} setze={(w) => hand('text', { kurztext: w })} />
          <Langtext key={p.langtext} wert={p.langtext} setze={(w) => hand('text', { langtext: w })} />
          <Eingabe name="Einheit" label="Einheit" wert={p.einheit} setze={(w) => hand('text', { einheit: w })} /></div></details>
        {p.neu && <label className="haken"><input type="checkbox" checked={p.textGeprueft} onChange={(e) => aendere({ ...p, textGeprueft: e.target.checked })} />Text geprüft</label>}
        <details><summary className="auf">Verschieben oder löschen</summary><div className="formular">
          <div className="reihe"><Knopf disabled={erste} aktion={() => verschiebe(-1)}>Nach oben</Knopf><Knopf disabled={letzte} aktion={() => verschiebe(1)}>Nach unten</Knopf></div>
          <label>In anderen Titel<select value={aktuell} onChange={(e) => inTitel(e.target.value)}>{titel.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <Knopf art="gefahr" aktion={entferne}>Position löschen</Knopf></div></details>
      </div>}
    </details>
  );
}

export function Langtext({ wert, setze, name = 'Langtext' }: { name?: string; wert: string; setze: (w: string) => unknown }) {
  const [t, setT] = useState(wert);
  return <label>{name}<textarea rows={6} value={t} onChange={(e) => setT(e.target.value)} onBlur={() => { if (t !== wert) void setze(t); }} /></label>;
}
