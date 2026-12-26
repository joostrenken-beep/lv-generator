import { lazy, Suspense, useState } from 'react';
import { beispielPdf } from '../beispiel/pdf.ts';
import { BEISPIEL_LV, BEISPIEL_PROJEKTE, type BPhase, gaebXml } from '../beispiel/generator.ts';
import type { ErkanntesLv } from '../kern/pdf/erkennung.ts';
import { dienst } from '../speicher/client.ts';
import type { Importvorschau } from '../speicher/dienst.ts';
import { anzahl, fehlertext, gehe, geld, leseDatei, PHASE, useDaten } from './hilfen.ts';
import { Diagnose, Hinweis, Knopf, Meldungen, MetadatenFormular } from './teile.tsx';

// Die PDF-Bibliothek ist groß und wird erst bei Bedarf geladen.
const PdfPruefung = lazy(() => import('./PdfPruefung.tsx'));

type Datei = { name: string; bytes: Uint8Array<ArrayBuffer> };

export function Import() {
  const [datei, setDatei] = useState<Datei | null>(null);
  const [v, setV] = useState<Importvorschau | null>(null);
  const [fehler, setFehler] = useState('');
  const [laedt, setLaedt] = useState(false);
  const { wert: projekte } = useDaten(() => dienst.projekte(), []);

  const { wert: entwurf, neu: entwurfNeu } = useDaten(() => dienst.entwurf(), []);
  const [pdf, setPdf] = useState<{ name: string; bytes: Uint8Array<ArrayBuffer>; erkannt?: ErkanntesLv; ersetzt: number | null } | null>(null);

  const waehle = (d: Datei) => {
    if (new TextDecoder('latin1').decode(d.bytes.slice(0, 1024)).includes('%PDF-')) {
      setDatei(null); setV(null); setFehler('');
      setPdf({ ...d, ersetzt: null });
    } else void pruefe(d, null);
  };
  const pruefe = async (d: Datei, basis: number | null) => {
    setDatei(d); setFehler(''); setLaedt(true);
    if (basis === null) setV(null);
    try {
      setV(await dienst.pruefeImport(d.name, d.bytes, basis));
    } catch (e) {
      setV(null); setFehler(fehlertext(e));
    } finally { setLaedt(false); }
  };
  const beispiel = (ph: BPhase) => pruefe({ name: `beispiel.x${ph}`, bytes: new TextEncoder().encode(gaebXml(BEISPIEL_LV, ph)) }, null);

  const dreiProjekte = async () => {
    try {
      for (const lv of BEISPIEL_PROJEKTE) {
        const name = `${lv.nummer}.x86`, bytes = new TextEncoder().encode(gaebXml(lv, '86'));
        const vor = await dienst.pruefeImport(name, bytes, null);
        if (vor.doppelt?.art !== 'datei') await dienst.speichere(name, bytes, vor.vorschlag, null);
      }
      gehe('/gruppen');
    } catch (e) { setFehler(fehlertext(e)); }
  };

  if (pdf)
    return <Suspense fallback={<p className="laden">PDF-Prüfung wird geladen …</p>}>
      <PdfPruefung key={pdf.name} start={pdf} projekte={(projekte ?? []).map((p) => p.name)} verwirf={async () => { await dienst.loescheEntwurf(); setPdf(null); entwurfNeu(); }} />
    </Suspense>;

  return (
    <>
      <h2>LV einlesen</h2>
      {entwurf && !datei && <section className="karte">
        <h3>Angefangene PDF-Prüfung</h3>
        <p className="umbruch">{entwurf.dateiname}, {anzahl(entwurf.erkannt.positionen.length, 'Position', 'Positionen')}. Ein neues PDF ersetzt diesen Zwischenstand.</p>
        <div className="reihe">
          <Knopf art="haupt" aktion={() => setPdf({ name: entwurf.dateiname, bytes: entwurf.bytes, erkannt: entwurf.erkannt, ersetzt: entwurf.ersetzt })}>Prüfung fortsetzen</Knopf>
          <Knopf aktion={async () => { await dienst.loescheEntwurf(); entwurfNeu(); }}>Verwerfen</Knopf>
        </div>
      </section>}
      <label className="dateiwahl">
        <input type="file" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) waehle(await leseDatei(f)); }} />
        <span className="knopf haupt">GAEB-Datei oder PDF auswählen</span>
        <small>X83, X84, X86 oder PDF mit Text (kein Scan). Die Datei bleibt auf diesem Gerät.</small>
      </label>
      {!datei && (
        <section className="karte">
          <h3>Mit erfundenen Daten ausprobieren</h3>
          <p>Kleines LV mit 17 Positionen, zwei Losen und allen Positionsarten.</p>
          <div className="reihe">
            <Knopf aktion={() => beispiel('83')}>Beispiel X83</Knopf>
            <Knopf aktion={() => beispiel('84')}>Beispiel X84</Knopf>
            <Knopf aktion={() => beispiel('86')}>Beispiel X86</Knopf>
            <Knopf aktion={() => waehle({ name: 'beispiel.pdf', bytes: beispielPdf(BEISPIEL_LV) })}>Beispiel PDF</Knopf>
          </div>
          <p>Für Suche und Preisauswertung: drei Projekte mit gleichen Leistungen und verschiedenen Preisen. Sie werden sofort gespeichert und lassen sich einzeln wieder löschen.</p>
          <Knopf aktion={dreiProjekte}>Drei Beispielprojekte laden</Knopf>
          {!datei && fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
        </section>
      )}
      {laedt && <p className="laden">Datei wird gelesen und geprüft …</p>}
      {datei && fehler && <>
        <Hinweis art="fehler"><b>{datei.name}</b><br />{fehler}</Hinweis>
        <Diagnose key={datei.name} lade={() => dienst.diagnose(datei.name, datei.bytes)} />
      </>}
      {datei && v && !laedt && <>
        <section className="karte">
          <h3 className="umbruch">{datei.name}</h3>
          <dl>
            <dt>Art</dt><dd>{PHASE[v.phase]}, Version {v.version || 'unbekannt'}</dd>
            <dt>Umfang</dt><dd>{anzahl(v.anzahl, 'Position', 'Positionen')}</dd>
            {v.phase !== '83' && <>
              <dt>Summe laut Datei</dt><dd className="betrag">{geld(v.summeAngegeben)}</dd>
              <dt>Summe gerechnet</dt><dd className="betrag">{geld(v.summeGerechnet)}</dd>
            </>}
          </dl>
          <small>Summen netto.</small>
        </section>
        {v.doppelt?.art === 'datei' && <Hinweis art="fehler">Diese Datei ist bereits als „{v.doppelt.bezeichnung}“ gespeichert.</Hinweis>}
        {v.doppelt?.art === 'inhalt' && <Hinweis art="warnung">Ein LV mit gleichem Inhalt ist bereits als „{v.doppelt.bezeichnung}“ gespeichert. Speichern Sie es nur, wenn das gewollt ist.</Hinweis>}
        {v.brauchtTexte && <Verknuepfung v={v} waehle={(id) => pruefe(datei, id)} />}
        <h3>Prüfergebnis</h3>
        <Meldungen liste={v.meldungen} />
        <Diagnose key={datei.name} lade={() => dienst.diagnose(datei.name, datei.bytes)} />
        {v.doppelt?.art !== 'datei' && <>
          <h3>Angaben zum LV</h3>
          <MetadatenFormular key={`${datei.name}-${v.verknuepftMit}`} start={v.vorschlag} projekte={(projekte ?? []).map((p) => p.name)} ohnePreise={v.phase === '83'} text="LV speichern"
            speichere={async (m) => gehe(`/lv/${await dienst.speichere(datei.name, datei.bytes, m, v.verknuepftMit)}`)} />
        </>}
      </>}
    </>
  );
}

function Verknuepfung({ v, waehle }: { v: Importvorschau; waehle: (id: number | null) => void }) {
  if (v.x83.length === 0)
    return <Hinweis art="warnung">Die Datei enthält keine Positionstexte. Lesen Sie zuerst die zugehörige X83 ein. Sie können das Angebot auch jetzt speichern und später verknüpfen.</Hinweis>;
  return (
    <section className="karte">
      <h3>Mit X83 verknüpfen</h3>
      <p>Die Datei enthält keine Positionstexte. Texte, Mengen und Positionsarten werden über die OZ aus der X83 ergänzt.</p>
      <label>Zugehörige X83
        <select value={v.verknuepftMit ?? ''} onChange={(e) => waehle(e.target.value ? Number(e.target.value) : null)}>
          <option value="">nicht verknüpfen</option>
          {v.x83.map((x) => <option key={x.id} value={x.id}>{x.bezeichnung} ({x.treffer} von {v.anzahl} OZ passen)</option>)}
        </select>
      </label>
    </section>
  );
}
