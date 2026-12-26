import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { hatPreise, pruefeSummen, rechneGp, summiere } from '../kern/gaeb/summen.ts';
import { alsGruppe, baueDokument, gruppeAufloesen, koennteGruppeSein, type ErkannterTitel, type ErkanntePosition, type ErkanntesLv, erkenneLv, type Feld, feldnamen, pdfDiagnose } from '../kern/pdf/erkennung.ts';
import type { PdfSeite } from '../kern/pdf/zeilen.ts';
import { ozSchluessel } from '../kern/ordnung.ts';
import { type Gliederung, ImportFehler, POSITIONSART_NAME, type Positionsart } from '../kern/typen.ts';
import { alsEingabe, alsText, Dez, euro, leseDeutscheZahl } from '../kern/zahl.ts';
import { leseSeiten, oeffnePdf, type PdfDokument } from '../pdf/lesen.ts';
import { dienst } from '../speicher/client.ts';
import type { Metadaten } from '../speicher/dienst.ts';
import { anzahl, fehlertext, gehe, useDaten } from './hilfen.ts';
import { Diagnose, Hinweis, Knopf, Meldungen, MetadatenFormular } from './teile.tsx';

pdfjs.GlobalWorkerOptions.workerPort ??= new Worker(new URL('../pdf/worker.ts', import.meta.url), { type: 'module' });

export interface PdfStart { name: string; bytes: Uint8Array<ArrayBuffer>; erkannt?: ErkanntesLv; ersetzt: number | null }

export default function PdfPruefung({ start, projekte, verwirf }: { start: PdfStart; projekte: string[]; verwirf: () => void }) {
  const [doc, setDoc] = useState<PdfDokument | null>(null);
  const [seiten, setSeiten] = useState<PdfSeite[]>([]);
  const [e, setE] = useState<ErkanntesLv | null>(start.erkannt ?? null);
  const [fehler, setFehler] = useState<{ text: string; code: string } | null>(null);
  const [stand, setStand] = useState('PDF wird geöffnet …');
  const [schritt, setSchritt] = useState<'positionen' | 'angaben'>('positionen');

  useEffect(() => {
    let weg = false;
    let d: PdfDokument | null = null;
    (async () => {
      let gelesen: PdfSeite[] = [];
      try {
        d = await oeffnePdf(start.bytes);
        if (weg) return;
        setDoc(d);
        if (start.erkannt) return;
        gelesen = await leseSeiten(d, (n) => { if (!weg) setStand(`Seite ${n} von ${d!.numPages} wird gelesen …`); });
        if (weg) return;
        setSeiten(gelesen);
        const neu = erkenneLv(gelesen, start.name);
        await dienst.beginneEntwurf(start.name, start.bytes, neu);
        gesichert.current = neu;
        if (!weg) setE(neu);
      } catch (x) {
        if (!weg) { setSeiten(gelesen); setFehler({ text: fehlertext(x), code: x instanceof ImportFehler ? x.code : 'unerwartet' }); }
      }
    })();
    return () => { weg = true; void d?.loadingTask.destroy(); };
  }, [start]);

  // Zwischenstand sichern: kurz nach der letzten Änderung, beim Verlassen und wenn die App in den Hintergrund geht.
  const gesichert = useRef<ErkanntesLv | null>(start.erkannt ?? null), aktuell = useRef(e);
  aktuell.current = e;
  const sichere = useRef(() => {
    const a = aktuell.current;
    if (!a || a === gesichert.current) return;
    gesichert.current = a;
    void dienst.aktualisiereEntwurf(a);
  });
  useEffect(() => { const t = setTimeout(sichere.current, 500); return () => clearTimeout(t); }, [e]);
  useEffect(() => {
    const s = sichere.current;
    document.addEventListener('visibilitychange', s);
    return () => { document.removeEventListener('visibilitychange', s); s(); };
  }, []);

  if (fehler) return <>
    <Hinweis art="fehler"><b>{start.name}</b><br />{fehler.text}</Hinweis>
    {seiten.length > 0 && <Diagnose lade={async () => pdfDiagnose(seiten, null, fehler.code)} />}
    <Knopf aktion={verwirf}>Andere Datei wählen</Knopf>
  </>;
  if (!e || !doc) return <p className="laden" role="status">{stand}</p>;
  return schritt === 'positionen'
    ? <Positionen doc={doc} e={e} setE={setE} name={start.name} weiter={() => { setSchritt('angaben'); scrollTo(0, 0); }} verwirf={verwirf}
        diagnose={async () => pdfDiagnose(seiten.length ? seiten : await leseSeiten(doc), e)} />
    : <Angaben start={start} e={e} projekte={projekte} zurueck={() => { setSchritt('positionen'); scrollTo(0, 0); }} />;
}

function Positionen({ doc, e, setE, name, weiter, verwirf, diagnose }: {
  doc: PdfDokument; e: ErkanntesLv; setE: (e: ErkanntesLv) => void; name: string; weiter: () => void; verwirf: () => void; diagnose: () => Promise<string>;
}) {
  const [seite, setSeite] = useState(e.positionen[0]?.seite ?? 1);
  const [ansicht, setAnsicht] = useState<'pdf' | 'liste'>('liste');
  const [offen, setOffen] = useState<number | null>(null);
  const [fragen, setFragen] = useState(false);
  const dok = useMemo(() => baueDokument(e), [e]);
  const abweichungen = useMemo(() => pruefeSummen(dok).filter((m) => m.schwere === 'fehler'), [dok]);
  const unsicher = e.positionen.filter((p) => p.unsicher.length > 0);
  const gewaehlt = e.positionen.find((p) => p.id === offen);

  const aendere = (id: number, neu: Partial<ErkanntePosition>) => setE({ ...e, positionen: e.positionen.map((p) => (p.id === id ? { ...p, ...neu } : p)) });
  const zeige = (p: ErkanntePosition) => {
    setSeite(p.seite); setOffen(p.id); setAnsicht('liste');
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`pos-${p.id}`)?.scrollIntoView({ block: 'center' })));
  };
  const naechste = () => {
    const i = e.positionen.findIndex((p) => p.id === offen);
    zeige([...e.positionen.slice(i + 1), ...e.positionen.slice(0, i + 1)].find((p) => p.unsicher.length > 0)!);
  };
  const fuegeEin = (nach: ErkanntePosition | null) => {
    const id = Math.max(0, ...e.positionen.map((p) => p.id)) + 1;
    const neu: ErkanntePosition = { id, oz: '', kurztext: '', langtext: '', menge: null, einheit: '', ep: null, gp: null, art: 'normal', pauschal: false, inSumme: true,
      seite, oben: nach?.unten ?? 0, unten: nach?.unten ?? 0, unsicher: ['oz', 'kurztext', 'menge', 'einheit', ...(hatPreise(dok) ? ['ep', 'gp'] as const : [])] };
    const i = nach ? e.positionen.indexOf(nach) + 1 : e.positionen.findIndex((p) => p.seite > seite);
    setE({ ...e, positionen: e.positionen.toSpliced(i < 0 ? e.positionen.length : i, 0, neu) });
    setOffen(id);
  };

  const hier = e.positionen.filter((p) => p.seite === seite);
  const summen = useMemo(() => {
    const m = new Map<string, Gliederung>();
    const geh = (g: Gliederung) => { m.set(ozSchluessel(g.oz), g); g.untergliederung.forEach(geh); };
    dok.gliederung.forEach(geh);
    return m;
  }, [dok]);
  const preise = hatPreise(dok);
  // Titel und Sammelgruppen stehen jeweils vor ihrer ersten Position auf dieser Seite.
  const gezeigt = new Set<ErkannterTitel>();
  const ueber = (p: ErkanntePosition): ErkannterTitel[] => {
    const t = (p.gruppe ?? p.oz.split('.').slice(0, -1).join('.')).split('.');
    return t.flatMap((_, i) => {
      const s = ozSchluessel(t.slice(0, i + 1).join('.'));
      const x = e.titel.find((y) => ozSchluessel(y.oz) === s);
      if (!x || gezeigt.has(x)) return [];
      gezeigt.add(x);
      return [x];
    });
  };
  const titelfeld = (t: ErkannterTitel) => <TitelFeld key={t.oz} t={t} g={preise ? summen.get(ozSchluessel(t.oz)) : undefined} hier={t.seite === seite}
    aendere={(neu) => setE({ ...e, titel: e.titel.map((x) => (x === t ? { ...x, ...neu } : x)) })} loese={() => setE(gruppeAufloesen(e, t))} />;
  return (
    <>
      <h2>PDF prüfen</h2>
      <p className="neben umbruch">{name}</p>
      <section className="karte">
        <dl>
          <dt>Erkannt</dt><dd>{anzahl(e.positionen.length, 'Position', 'Positionen')}</dd>
          {hatPreise(dok) && <>
            <dt>Summe laut PDF</dt><dd className="betrag">{e.summe ? euro(new Dez(e.summe)) : 'nicht gefunden'}</dd>
            <dt>Summe gerechnet</dt><dd className="betrag">{euro(summiere(dok.gliederung).gerechnet)}</dd></>}
          <dt>Zu prüfen</dt><dd>{anzahl(unsicher.length, 'Position', 'Positionen')}</dd>
        </dl>
        {abweichungen.length > 0 && <Meldungen liste={abweichungen} />}
        {unsicher.length > 0 && <Knopf aktion={naechste}>Nächste unsichere Position</Knopf>}
        {e.entfernt.length > 0 && <details className="entfernt"><summary>Entfernte Kopf- und Fußzeilen ansehen</summary><ul>{e.entfernt.map((t) => <li key={t} className="umbruch">{t}</li>)}</ul></details>}
      </section>

      <div className="seitenwahl">
        <Knopf aktion={() => setSeite(seite - 1)} disabled={seite <= 1}>Zurück</Knopf>
        <span>Seite {seite} von {doc.numPages}</span>
        <Knopf aktion={() => setSeite(seite + 1)} disabled={seite >= doc.numPages}>Weiter</Knopf>
        <div className="umschalter" role="group" aria-label="Ansicht">
          <button type="button" aria-pressed={ansicht === 'pdf'} onClick={() => setAnsicht('pdf')}>PDF-Seite</button>
          <button type="button" aria-pressed={ansicht === 'liste'} onClick={() => setAnsicht('liste')}>Erkannt</button>
        </div>
      </div>
      <div className={`pruefansicht zeigt-${ansicht}`}>
        <Seitenbild doc={doc} seite={seite} markiert={gewaehlt?.seite === seite ? gewaehlt : null} sichtbar={ansicht} />
        <div className="erkannt">
          {hier.length === 0 && <p className="neben">Auf dieser Seite beginnt keine Position.</p>}
          {hier.map((p) => <Fragment key={p.id}>{ueber(p).map(titelfeld)}<PositionKarte p={p} gruppen={e.titel}
            alsGruppe={koennteGruppeSein(e, p) ? () => { setE(alsGruppe(e, p)); setOffen(null); } : null} offen={offen === p.id} oeffne={(an) => setOffen(an ? p.id : null)} aendere={(neu) => aendere(p.id, neu)}
            zeigePdf={() => setAnsicht('pdf')} loesche={() => { setE({ ...e, positionen: e.positionen.filter((x) => x !== p) }); setOffen(null); }} fuegeEin={() => fuegeEin(p)} /></Fragment>)}
          {e.titel.filter((t) => t.seite === seite && !gezeigt.has(t)).map(titelfeld)}
          {hier.length === 0 && <Knopf art="text" aktion={() => fuegeEin(null)}>Position hinzufügen</Knopf>}
        </div>
      </div>

      <Knopf art="haupt" aktion={weiter}>Weiter zu Prüfergebnis und Angaben</Knopf>
      <div><Diagnose lade={diagnose} /></div>
      {!fragen ? <Knopf art="text" aktion={() => setFragen(true)}>Prüfung verwerfen</Knopf>
        : <Hinweis art="warnung"><p>Alle Korrekturen an diesem PDF verwerfen?</p><div className="reihe"><Knopf art="gefahr" aktion={verwirf}>Verwerfen</Knopf><Knopf aktion={() => setFragen(false)}>Abbrechen</Knopf></div></Hinweis>}
    </>
  );
}

function Seitenbild({ doc, seite, markiert, sichtbar }: { doc: PdfDokument; seite: number; markiert: ErkanntePosition | null; sichtbar: string }) {
  const rahmen = useRef<HTMLDivElement>(null), bild = useRef<HTMLCanvasElement>(null), marke = useRef<HTMLDivElement>(null);
  const [masse, setMasse] = useState<{ b: number; h: number } | null>(null);
  const [fehler, setFehler] = useState(false);
  const [gross, setGross] = useState(false);
  useEffect(() => {
    // Verdeckt auf schmalen Handys: erst zeichnen, wenn die Ansicht sichtbar wird.
    if (!rahmen.current?.clientWidth) return;
    let weg = false, abbruch: (() => void) | undefined;
    setFehler(false);
    (async () => {
      const s = await doc.getPage(seite);
      const roh = s.getViewport({ scale: 1 });
      const sicht = s.getViewport({ scale: Math.min(4, (rahmen.current!.clientWidth * (gross ? 2.2 : 1) * Math.min(devicePixelRatio, 2.5)) / roh.width) });
      const c = bild.current;
      if (weg || !c) return;
      c.width = sicht.width; c.height = sicht.height;
      setMasse({ b: roh.width, h: roh.height });
      const auftrag = s.render({ canvas: c, viewport: sicht });
      abbruch = () => auftrag.cancel();
      await auftrag.promise;
      s.cleanup();
    })().catch((x) => { if (!weg && !(x instanceof Error && x.name === 'RenderingCancelledException')) setFehler(true); });
    return () => { weg = true; abbruch?.(); };
  }, [doc, seite, sichtbar, gross]);
  useEffect(() => { if (sichtbar === 'pdf') marke.current?.scrollIntoView({ block: 'center' }); }, [markiert?.id, sichtbar, masse, gross]);
  return (
    <div className="seitenbild">
      <Knopf art="text" aktion={() => setGross(!gross)}>{gross ? 'Ganze Seite zeigen' : 'Seite vergrößern'}</Knopf>
      {fehler && <Hinweis art="warnung">Diese Seite kann nicht dargestellt werden. Die erkannten Daten sind davon nicht betroffen.</Hinweis>}
      <div className="ausschnitt" ref={rahmen} tabIndex={0} role="region" aria-label="PDF-Ausschnitt"><div className={gross ? 'blatt gross' : 'blatt'}>
        <canvas ref={bild} role="img" aria-label={`PDF-Seite ${seite}`} />
        {markiert && masse && markiert.unten > markiert.oben && <div ref={marke} className="fundstelle" style={{ top: `${(markiert.oben / masse.h) * 100}%`, height: `${((markiert.unten - markiert.oben) / masse.h) * 100}%` }} />}
      </div></div>
    </div>
  );
}

function TitelFeld({ t, g, hier, aendere, loese }: { t: ErkannterTitel; g: Gliederung | undefined; hier: boolean; aendere: (n: Partial<ErkannterTitel>) => void; loese: () => void }) {
  const gerechnet = g && summiere([g]).gerechnet;
  const passt = !g?.summe || g.summe.eq(gerechnet!);
  return (
    <div className="titelfeld">
      {hier ? <label>{t.ausPosition ? 'Sammelgruppe' : 'Titel'} {t.oz}<input value={t.bezeichnung} onChange={(x) => aendere({ bezeichnung: x.target.value })} /></label>
        : <b>{t.oz} {t.bezeichnung} <span className="neben">(ab Seite {t.seite})</span></b>}
      {gerechnet && <small className={passt ? '' : 'unsicher'}>{g.summe ? `Summe laut PDF ${euro(g.summe)}, gerechnet ${euro(gerechnet)}` : `Summe gerechnet ${euro(gerechnet)}, im PDF keine Summe gefunden`}</small>}
      {hier && t.ausPosition && <Knopf art="text" aktion={loese}>Doch eine Einzelposition</Knopf>}
    </div>
  );
}

function Zahlfeld({ name, wert, unsicher, aendere }: { name: string; wert: string | null; unsicher: boolean; aendere: (w: string | null) => void }) {
  const [text, setText] = useState(alsEingabe(wert));
  const gueltig = text.trim() === '' || leseDeutscheZahl(text) !== null;
  return (
    <label className={unsicher ? 'unsicher' : ''}>{name}
      <input inputMode="decimal" value={text} aria-invalid={!gueltig} onChange={(x) => {
        setText(x.target.value);
        const z = leseDeutscheZahl(x.target.value);
        if (z !== null || x.target.value.trim() === '') aendere(alsText(z));
      }} />
      {!gueltig && <small>Bitte als 1.234,56 schreiben.</small>}
    </label>
  );
}

function PositionKarte({ p, gruppen, alsGruppe, offen, oeffne, aendere, zeigePdf, loesche, fuegeEin }: {
  p: ErkanntePosition; gruppen: ErkannterTitel[]; alsGruppe: (() => void) | null; offen: boolean; oeffne: (an: boolean) => void; aendere: (n: Partial<ErkanntePosition>) => void; zeigePdf: () => void; loesche: () => void; fuegeEin: () => void;
}) {
  const dez = (s: string | null) => (s === null ? null : new Dez(s));
  const soll = rechneGp({ menge: dez(p.menge), ep: dez(p.ep), art: p.art, pauschal: p.pauschal, nachlassProzent: null } as Parameters<typeof rechneGp>[0]);
  const passt = soll !== null && p.gp !== null && soll.eq(p.gp);
  // Ein geändertes Feld gilt als geprüft. Geht die Rechnung auf, gelten alle drei Zahlen als geprüft.
  const setze = (feld: Feld, neu: Partial<ErkanntePosition>) => {
    const n = { ...p, ...neu };
    const s = rechneGp({ menge: dez(n.menge), ep: dez(n.ep), art: n.art, pauschal: n.pauschal, nachlassProzent: null } as Parameters<typeof rechneGp>[0]);
    const stimmt = s !== null && n.gp !== null && s.eq(n.gp);
    aendere({ ...neu, unsicher: p.unsicher.filter((f) => f !== feld && !(stimmt && ['menge', 'ep', 'gp'].includes(f))) });
  };
  const u = (f: Feld) => p.unsicher.includes(f);
  const kl = (f: Feld) => (u(f) ? 'unsicher' : '');
  const [ersteZeile = '', ...rest] = p.langtext.split('\n');
  return (
    <details id={`pos-${p.id}`} className={`pdfpos ${p.unsicher.length ? 'pruefen' : ''}`} open={offen} onToggle={(x) => { if (x.currentTarget.open !== offen) oeffne(x.currentTarget.open); }}>
      <summary>
        <span><span className="oz">{p.oz || 'neu'}</span> {p.kurztext || <i>ohne Kurztext</i>}</span>
        <span className="neben">{p.art === 'zuschlag' ? 'Zuschlag' : `${alsEingabe(p.menge) || '–'} ${p.einheit}`}{p.ep && ` × ${euro(dez(p.ep))}`}{p.gp && ` = ${euro(dez(p.gp))}`}</span>
        {p.unsicher.length > 0 && <span className="marke warnung">Prüfen: {feldnamen(p.unsicher)}</span>}
      </summary>
      {offen && <div className="formular">
        {alsGruppe && <Hinweis art="warnung"><p>Hier stehen weder Menge noch Preis. Ist das die Überschrift einer Sammelgruppe, werden ihr die folgenden Positionen zugeordnet.</p><Knopf aktion={alsGruppe}>Als Sammelgruppe führen</Knopf></Hinweis>}
        <label className={kl('oz')}>Ordnungszahl<input value={p.oz} onChange={(x) => setze('oz', { oz: x.target.value })} /></label>
        <label className={kl('kurztext')}>Kurztext<textarea rows={2} value={p.kurztext} onChange={(x) => setze('kurztext', { kurztext: x.target.value })} /></label>
        {ersteZeile && <Knopf art="text" aktion={() => setze('kurztext', { kurztext: `${p.kurztext} ${ersteZeile}`.trim(), langtext: rest.join('\n') })}>Erste Langtextzeile zum Kurztext nehmen</Knopf>}
        <label>Langtext<textarea rows={5} value={p.langtext} onChange={(x) => aendere({ langtext: x.target.value })} /></label>
        <div className="paar">
          <Zahlfeld name={p.art === 'zuschlag' ? 'Bezugsbetrag' : 'Menge'} wert={p.menge} unsicher={u('menge')} aendere={(menge) => setze('menge', { menge })} />
          <label className={kl('einheit')}>Einheit<input value={p.einheit} onChange={(x) => setze('einheit', { einheit: x.target.value })} /></label>
        </div>
        <div className="paar">
          <Zahlfeld name={p.art === 'zuschlag' ? 'Zuschlag in %' : 'Einheitspreis'} wert={p.ep} unsicher={u('ep')} aendere={(ep) => setze('ep', { ep })} />
          <Zahlfeld name="Gesamtpreis" wert={p.gp} unsicher={u('gp')} aendere={(gp) => setze('gp', { gp })} />
        </div>
        {soll !== null && p.gp !== null && !passt && <Hinweis art="fehler">Die Rechnung ergibt {euro(soll)}, eingetragen sind {euro(dez(p.gp))}.</Hinweis>}
        <label className={kl('art')}>Positionsart<select value={p.art} onChange={(x) => { const art = x.target.value as Positionsart; setze('art', { art, inSumme: art !== 'alternativ' && art !== 'bedarf' }); }}>
          {Object.entries(POSITIONSART_NAME).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        {gruppen.some((t) => t.ausPosition) && <label>Gehört zu<select value={p.gruppe ?? ''} onChange={(x) => aendere({ gruppe: x.target.value || undefined })}>
          <option value="">Titel laut Ordnungszahl</option>{gruppen.filter((t) => t.ausPosition).map((t) => <option key={t.oz} value={t.oz}>{t.oz} {t.bezeichnung}</option>)}</select></label>}
        <label className="haken"><input type="checkbox" checked={p.inSumme} onChange={(x) => aendere({ inSumme: x.target.checked })} />Gesamtpreis zählt zur Summe</label>
        <div className="reihe">
          {p.unsicher.length > 0 && <Knopf art="haupt" aktion={() => aendere({ unsicher: [] })}>Angaben stimmen</Knopf>}
          <span className="nur-schmal"><Knopf aktion={zeigePdf}>Im PDF zeigen</Knopf></span>
          <Knopf aktion={fuegeEin}>Position danach einfügen</Knopf>
          <Knopf art="gefahr" aktion={loesche}>Position entfernen</Knopf>
        </div>
      </div>}
    </details>
  );
}

function Angaben({ start, e, projekte, zurueck }: { start: PdfStart; e: ErkanntesLv; projekte: string[]; zurueck: () => void }) {
  const dok = useMemo(() => baueDokument(e), [e]);
  const preise = hatPreise(dok);
  const { wert: d, fehler } = useDaten(async () => ({
    doppelt: await dienst.pruefePdf(start.bytes, summiere(dok.gliederung).gerechnet.toFixed(2), e.positionen.length, start.ersetzt),
    vorhanden: start.ersetzt === null ? null : (await dienst.lvDetail(start.ersetzt)).lv,
  }), []);
  if (fehler) return <Hinweis art="fehler">{fehler}</Hinweis>;
  if (!d) return <p className="laden">Wird geprüft …</p>;
  // Ein PDF verrät nicht zuverlässig, ob es Angebot oder Auftrag ist. Davon hängt der Median ab, also bewusst wählen lassen.
  const offen = '' as Metadaten['preisart'];
  const bisher = d.vorhanden && { ...d.vorhanden, preisart: preise && d.vorhanden.preisart === 'ohne' ? offen : d.vorhanden.preisart };
  const vorschlag: Metadaten = bisher ?? {
    projekt: e.projektname, ort: '', massnahmenart: '', bezeichnung: [e.projektname, e.bieter].filter(Boolean).join(' – '), preisstand: e.datum.slice(0, 7), vergabeart: '',
    preisart: preise ? offen : 'ohne', bieter: e.bieter,
  };
  return (
    <>
      <Knopf art="text" aktion={zurueck}>Zurück zu den Positionen</Knopf>
      <h2>Prüfergebnis und Angaben</h2>
      <Meldungen liste={[...dok.meldungen, ...pruefeSummen(dok)]} />
      {d.doppelt?.art === 'datei' && <Hinweis art="fehler">Diese Datei ist bereits als „{d.doppelt.bezeichnung}“ gespeichert.</Hinweis>}
      {d.doppelt?.art === 'inhalt' && <Hinweis art="warnung">„{d.doppelt.bezeichnung}“ hat dieselbe Summe und gleich viele Positionen. Vermutlich ist dieses LV schon vorhanden.</Hinweis>}
      {d.doppelt?.art !== 'datei' && <MetadatenFormular start={vorschlag} projekte={projekte} ohnePreise={!preise} text={start.ersetzt === null ? 'LV speichern' : 'Korrektur speichern'}
        speichere={async (m) => gehe(`/lv/${await dienst.speicherePdf(start.name, start.bytes, { ...m, preisart: preise ? m.preisart : 'ohne' }, e, start.ersetzt)}`)} />}
    </>
  );
}
