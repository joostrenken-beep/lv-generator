import { useState } from 'react';
import { POSITIONSART_NAME } from '../kern/typen.ts';
import { dienst } from '../speicher/client.ts';
import type { GlZeile, LvZeile, PosZeile } from '../speicher/dienst.ts';
import type { SchemaErgebnis } from '../kern/gaeb/schema.ts';
import { anzahl, datum, fehlertext, gehe, geld, monat, PHASE, PREISART, useDaten, zahl } from './hilfen.ts';
import { Diagnose, Hinweis, Knopf, Meldungen, MetadatenFormular } from './teile.tsx';

export function Detail({ id }: { id: number }) {
  const { wert: d, fehler, neu } = useDaten(() => dienst.lvDetail(id), [id]);
  const [bearbeiten, setBearbeiten] = useState(false);
  if (fehler) return <Hinweis art="fehler">{fehler}</Hinweis>;
  if (!d) return <p className="laden">LV wird geladen …</p>;
  const { lv } = d;
  return (
    <>
      <a className="zurueck" href="#/lvs">Alle LVs</a>
      <h2>{lv.bezeichnung}</h2>
      <p className="neben">{lv.projekt}{lv.ort && `, ${lv.ort}`}</p>
      <section className="karte">
        <dl>
          <dt>Art</dt><dd>{PHASE[lv.phase]}</dd>
          {lv.preisart !== 'ohne' && <>
            <dt>Preise</dt><dd>{PREISART[lv.preisart]}, Stand {monat(lv.preisstand)}</dd>
            {lv.bieter && <><dt>Bieter (intern)</dt><dd>{lv.bieter}</dd></>}
            <dt>Summe laut Datei</dt><dd className="betrag">{geld(lv.summeAngegeben)}</dd>
            <dt>Summe gerechnet</dt><dd className="betrag">{geld(lv.summeGerechnet)}</dd>
          </>}
          <dt>Quelle</dt><dd className="umbruch">{lv.dateiname}, eingelesen am {datum(lv.importiertAm)}</dd>
        </dl>
        <Knopf art="text" aktion={() => setBearbeiten(!bearbeiten)}>{bearbeiten ? 'Bearbeiten schließen' : 'Angaben bearbeiten'}</Knopf>
        {bearbeiten && <MetadatenFormular start={lv} projekte={[]} ohnePreise={lv.preisart === 'ohne'} text="Änderungen speichern"
          speichere={async (m) => { await dienst.aendereMetadaten(id, m); setBearbeiten(false); neu(); }} />}
      </section>
      {lv.preisart !== 'ohne' && <Nachverknuepfen lv={lv} fertig={neu} />}
      <h3>Prüfergebnis</h3>
      <Meldungen liste={d.meldungen} />
      <h3>Positionen</h3>
      {d.vorbemerkungen.length > 0 && <details className="gliederung"><summary><span className="name">Vorbemerkungen</span></summary>{d.vorbemerkungen.map((v, i) => <p className="langtext" key={i}>{v}</p>)}</details>}
      {d.gliederung.map((g) => <Titel key={g.id} g={g} offen={d.gliederung.length < 4 && g.unter.length > 0} preise={lv.preisart !== 'ohne'} />)}
      <h3>Weitere Aktionen</h3>
      {lv.phase === 'pdf'
        ? <Knopf aktion={async () => { await dienst.entwurfAusLv(id); gehe('/import'); }}>Erkannte Positionen korrigieren</Knopf>
        : <><SchemaPruefung id={id} /><Diagnose lade={() => dienst.diagnoseLv(id)} /></>}
      <Loeschen lv={lv} />
    </>
  );
}

function Titel({ g, offen: start, preise }: { g: GlZeile; offen: boolean; preise: boolean }) {
  const [offen, setOffen] = useState(start);
  return (
    <details className="gliederung" open={offen} onToggle={(e) => { if (e.target === e.currentTarget) setOffen(e.currentTarget.open); }}>
      <summary>
        <span className="oz">{g.oz}</span> <span className="name">{g.istLos && 'Los: '}{g.bezeichnung || 'ohne Bezeichnung'}</span>
        {preise && g.summe && <span className="betrag">{geld(g.summe)}</span>}
      </summary>
      {/* Erst beim Aufklappen aufbauen, damit auch große LVs flüssig bleiben. */}
      {offen && <div className="inhalt">
        {g.hinweise.map((h, i) => <p className="hinweistext" key={i}>{h}</p>)}
        {g.positionen.map((p) => <Position key={p.id} p={p} preise={preise} />)}
        {g.unter.map((u) => <Titel key={u.id} g={u} offen={false} preise={preise} />)}
      </div>}
    </details>
  );
}

function Position({ p, preise }: { p: PosZeile; preise: boolean }) {
  return (
    <details className="position">
      <summary>
        <span className="kopf"><span className="oz">{p.oz}</span> {p.kurztext || <i>ohne Kurztext</i>}</span>
        {(p.art !== 'normal' || p.pauschal) && <span className="marken">
          {p.art !== 'normal' && <span className="marke">{POSITIONSART_NAME[p.art]}</span>}
          {p.pauschal && <span className="marke">pauschal</span>}
          {!p.inSumme && <span className="marke warnung">nicht in Summe</span>}
        </span>}
        <span className="zahlen">
          <span>{p.art === 'zuschlag' ? (p.ep ? `${zahl(p.ep)} % auf ${geld(p.menge)}` : 'Zuschlag') : `${zahl(p.menge)} ${p.einheit}`}</span>
          {preise && p.art !== 'zuschlag' && <span>× {geld(p.ep)}</span>}
          {preise && <b className="betrag">{geld(p.gp)}</b>}
        </span>
      </summary>
      <p className="langtext">{p.langtext || 'Kein Langtext vorhanden.'}</p>
      <p><a href={`#/pos/${p.id}`}>Preise und Merkmale ansehen</a></p>
      {p.seite && <p className="neben">Quelle: PDF, Seite {p.seite}</p>}
      {p.bieterangaben.map((b) => <p key={b.kennung} className="neben">Bieterangabe {b.kennung}: {b.vortext} {b.antwort || 'offen'} {b.nachtext}</p>)}
    </details>
  );
}

function Nachverknuepfen({ lv, fertig }: { lv: LvZeile; fertig: () => void }) {
  const { wert: alle } = useDaten(() => dienst.listeLvs(), [lv.id]);
  const [wahl, setWahl] = useState('');
  const [fehler, setFehler] = useState('');
  const x83 = (alle ?? []).filter((l) => l.phase === '83');
  if (lv.basisLvId !== null) {
    const b = x83.find((l) => l.id === lv.basisLvId);
    return b ? <p className="neben">Verknüpft mit <a href={`#/lv/${b.id}`}>{b.bezeichnung}</a> (X83)</p> : null;
  }
  if (lv.phase !== '84' || x83.length === 0) return null;
  return (
    <section className="karte">
      <h3>Mit X83 verknüpfen</h3>
      <label>Zugehörige X83<select value={wahl} onChange={(e) => setWahl(e.target.value)}><option value="">bitte wählen</option>{x83.map((l) => <option key={l.id} value={l.id}>{l.bezeichnung}</option>)}</select></label>
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <Knopf disabled={!wahl} aktion={async () => { try { await dienst.verknuepfeNachtraeglich(lv.id, Number(wahl)); fertig(); } catch (e) { setFehler(fehlertext(e)); } }}>Verknüpfen</Knopf>
    </section>
  );
}

function SchemaPruefung({ id }: { id: number }) {
  const [e, setE] = useState<SchemaErgebnis | null>(null);
  return (
    <>
      <Knopf aktion={async () => setE(await dienst.pruefeSchema(id))}>Gegen GAEB-Schema prüfen</Knopf>
      {e?.status === 'gueltig' && <Hinweis art="gut">Die Datei entspricht dem Schema {e.schema}.</Hinweis>}
      {e?.status === 'kein-schema' && <Hinweis art="warnung">Für diese Datei ist kein passendes Schema hinterlegt. Schemadateien können Sie unter <a href="#/mehr">Mehr</a> laden.</Hinweis>}
      {e && (e.status === 'ungueltig' || e.status === 'schema-defekt') && <Hinweis art="fehler">
        {e.status === 'ungueltig' ? `Die Datei weicht vom Schema ${e.schema} ab (${anzahl(e.fehler.length, 'Stelle', 'Stellen')}). Technische Meldungen:` : `Das Schema ${e.schema} konnte nicht geladen werden. Vermutlich fehlt eine zugehörige Hilfsdatei. Technische Meldungen:`}
        <ul>{e.fehler.slice(0, 20).map((f, i) => <li key={i} className="umbruch">{f.zeile ? `Zeile ${f.zeile}: ` : ''}{f.text}</li>)}</ul></Hinweis>}
    </>
  );
}

function Loeschen({ lv }: { lv: LvZeile }) {
  const [sicher, setSicher] = useState(false);
  if (!sicher) return <Knopf art="gefahr" aktion={() => setSicher(true)}>LV löschen</Knopf>;
  return (
    <Hinweis art="warnung">
      <p>„{lv.bezeichnung}“ mit {anzahl(lv.anzahl, 'Position', 'Positionen')} endgültig löschen?</p>
      <div className="reihe">
        <Knopf art="gefahr" aktion={async () => { await dienst.loesche(lv.id); gehe('/lvs'); }}>Endgültig löschen</Knopf>
        <Knopf aktion={() => setSicher(false)}>Abbrechen</Knopf>
      </div>
    </Hinweis>
  );
}
