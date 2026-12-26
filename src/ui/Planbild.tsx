import { type MouseEvent, useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beispielPlan } from '../beispiel/plan.ts';
import { meterJePunkt, planAlsHaltungen, setzeAnschluss, setzeSchacht, streckenlaenge } from '../kern/lv/plan.ts';
import { type Plan, PLAN_LEER, type Punkt, type Stand } from '../kern/lv/stand.ts';
import { oeffnePdf } from '../pdf/lesen.ts';
import { dienst } from '../speicher/client.ts';
import type { ProjektDetail } from '../speicher/projekt.ts';
import { anzahl, fehlertext, gehe, leseDatei, zahl } from './hilfen.ts';
import { Eingabe, type Setze } from './Projekt.tsx';
import { Hinweis, Knopf } from './teile.tsx';

pdfjs.GlobalWorkerOptions.workerPort ??= new Worker(new URL('../pdf/worker.ts', import.meta.url), { type: 'module' });

/** Zeichenbare Vorlage, gleich ob PDF-Seite oder Foto. */
interface Bild { breite: number; hoehe: number; seiten: number; zeichne: (c: HTMLCanvasElement, breite: number) => Promise<void>; ende: () => void }
const MAX_KANTE = 4096;

async function oeffne(bytes: Uint8Array<ArrayBuffer>, seite: number): Promise<Bild> {
  if (bytes[0] === 0x25 && bytes[1] === 0x50) {
    const doc = await oeffnePdf(bytes), s = await doc.getPage(Math.min(seite, doc.numPages)), eins = s.getViewport({ scale: 1 });
    let laufend: { cancel: () => void } | null = null;
    return { breite: eins.width, hoehe: eins.height, seiten: doc.numPages, ende: () => void doc.loadingTask.destroy(), zeichne: async (c, breite) => {
      laufend?.cancel();
      const sicht = s.getViewport({ scale: breite / eins.width });
      c.width = Math.round(sicht.width); c.height = Math.round(sicht.height);
      const a = s.render({ canvas: c, viewport: sicht });
      laufend = a;
      await a.promise.catch((e: unknown) => { if (!(e instanceof Error && e.name === 'RenderingCancelledException')) throw e; });
    } };
  }
  let b: ImageBitmap;
  try { b = await createImageBitmap(new Blob([bytes])); } catch { throw new Error('Die Datei ist weder ein PDF noch ein lesbares Bild. Bitte verwenden Sie PDF, JPG oder PNG.'); }
  return { breite: b.width, hoehe: b.height, seiten: 1, ende: () => b.close(), zeichne: async (c, breite) => { c.width = breite; c.height = Math.round((breite * b.height) / b.width); c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); } };
}

const WERKZEUG = [['massstab', 'Maßstab'], ['schacht', 'Kanal'], ['anschluss', 'Anschluss']] as const;
type Werkzeug = (typeof WERKZEUG)[number][0];

export default function Planbild({ d, setze, speichere }: { d: ProjektDetail; setze: Setze; speichere: (s: Partial<Stand>) => Promise<string | null> }) {
  const p = d.stand.plan;
  const [bild, setBild] = useState<Bild | null>(null), [fehler, setFehler] = useState(''), [zoom, setZoom] = useState(1), [flaeche, setFlaeche] = useState(0);
  const [werkzeug, setWerkzeug] = useState<Werkzeug>(p.massstab ? 'schacht' : 'massstab');
  const [voriger, setVoriger] = useState<string | null>(p.strecken.at(-1)?.bis ?? null), [punkte, setPunkte] = useState<Punkt[]>([]), [ladung, setLadung] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null), rahmen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let weg = false, b: Bild | null = null;
    setBild(null); setFehler('');
    dienst.planDatei(d.id).then(async (f) => {
      if (!f) return;
      b = await oeffne(f.bytes, p.seite);
      if (weg) b.ende(); else setBild(b);
    }).catch((e) => { if (!weg) setFehler(fehlertext(e)); });
    return () => { weg = true; b?.ende(); };
  }, [d.id, p.seite, ladung]);
  useEffect(() => {
    const r = rahmen.current;
    if (!r) return;
    const o = new ResizeObserver(() => setFlaeche(r.clientWidth));
    o.observe(r);
    return () => o.disconnect();
  }, [bild]);
  useEffect(() => {
    if (!bild || !canvas.current || !flaeche) return;
    const grenze = MAX_KANTE / Math.max(1, bild.hoehe / bild.breite);
    bild.zeichne(canvas.current, Math.round(Math.min(flaeche * zoom * devicePixelRatio, grenze))).catch((e) => setFehler(fehlertext(e)));
  }, [bild, flaeche, zoom]);

  const datei = async (f: File | undefined) => { if (f) { const { name, bytes } = await leseDatei(f); await uebernimm(name, bytes); } };
  const uebernimm = async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
    // Erst prüfen, ob die Datei lesbar ist, bevor sie einen vorhandenen Plan ersetzt.
    try { (await oeffne(bytes, 1)).ende(); } catch (e) { return setFehler(fehlertext(e)); }
    const x = await setze(() => dienst.speicherePlan(d.id, name, bytes));
    if (x) return setFehler(x);
    setWerkzeug('massstab'); setVoriger(null); setPunkte([]); setZoom(1); setLadung((n) => n + 1);
  };
  const wahl = (text: string) => <label className="dateiwahl"><input type="file" accept=".pdf,image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void datei(f); }} /><span className={d.planName ? 'knopf text' : 'knopf haupt'}>{text}</span></label>;

  if (!d.planName) return <><h2>Plan hochladen</h2><p>Laden Sie einen Lageplan als PDF oder Foto. Danach tippen Sie an, von wo bis wo der Kanal gebaut wird. Der Plan bleibt auf diesem Gerät.</p>{fehler && <Hinweis art="fehler">{fehler}</Hinweis>}{wahl('Plan auswählen')}<p>Zum Ausprobieren gibt es einen erfundenen Lageplan im Maßstab 1:500.</p><Knopf aktion={() => uebernimm('Beispielplan.pdf', beispielPlan())}>Beispielplan verwenden</Knopf></>;

  /** Planeinheiten je Bildschirmpunkt, damit Zeichen in jeder Vergrößerung gleich groß bleiben */
  const e = bild && flaeche ? bild.breite / (flaeche * zoom) : 1;
  const plan = (n: Plan) => speichere({ plan: n });
  const start = p.schaechte.some((s) => s.name === voriger) ? voriger : null;
  const tippe = (x: MouseEvent<SVGSVGElement>) => {
    const r = x.currentTarget.getBoundingClientRect(), q = { x: ((x.clientX - r.left) / r.width) * bild!.breite, y: ((x.clientY - r.top) / r.height) * bild!.hoehe };
    if (werkzeug === 'massstab') setPunkte(punkte.length === 1 ? [punkte[0]!, q] : [q]);
    else if (werkzeug === 'schacht') { const n = setzeSchacht(p, q, start, 22 * e); setVoriger(n.name); if (n.plan.schaechte !== p.schaechte || n.plan.strecken !== p.strecken) void plan(n.plan); }
    else void plan(setzeAnschluss(p, q));
  };
  const m = meterJePunkt(p), a = werkzeug === 'massstab' && punkte.length ? punkte : p.massstab ? [p.massstab.a, p.massstab.b] : [];
  const laengen = p.strecken.map((_, i) => streckenlaenge(p, i)), gesamt = laengen.reduce((n, l) => n + Number(l), 0);
  const ort = (n: string) => p.schaechte.find((s) => s.name === n)!;
  return (
    <>
      <h2>Plan</h2>
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <div className="werkzeuge">
        <div className="werkzeug" role="group" aria-label="Werkzeug">{WERKZEUG.map(([w, n]) => <button type="button" key={w} aria-pressed={werkzeug === w} disabled={(w === 'schacht' && !m) || (w === 'anschluss' && !p.strecken.length)} onClick={() => { setWerkzeug(w); setPunkte([]); }}>{n}</button>)}</div>
        <p>{werkzeug === 'massstab' ? (punkte.length === 0 ? 'Tippen Sie zwei Punkte an, deren Abstand Sie kennen, zum Beispiel die Enden der Maßstabsleiste.' : punkte.length === 1 ? 'Tippen Sie jetzt den zweiten Punkt an.' : 'Tragen Sie unten den Abstand ein.')
          : werkzeug === 'schacht' ? (start ? `Der nächste Punkt wird mit ${start} verbunden.` : 'Tippen Sie den ersten Schacht an.') : 'Tippen Sie jeden Hausanschluss an. Er zählt zur nächstgelegenen Haltung.'}</p>
        <div className="zeile"><div className="reihe"><Knopf disabled={zoom <= 1} aktion={() => setZoom(zoom / 2)}>Kleiner</Knopf><Knopf disabled={zoom >= 8} aktion={() => setZoom(zoom * 2)}>Größer</Knopf></div>
          {werkzeug === 'schacht' && start && <Knopf art="text" aktion={() => setVoriger(null)}>Neuer Strang</Knopf>}</div>
      </div>
      {werkzeug === 'massstab' && punkte.length === 2 && <section className="karte"><Eingabe name="Abstand" label="Abstand der beiden Punkte (m)" zahl wert="" setze={async (w) => {
        if (!Number(w)) return setFehler('Der Abstand muss größer als 0 sein.');
        setFehler(''); await plan({ ...p, massstab: { a: punkte[0]!, b: punkte[1]!, meter: w } }); setPunkte([]); setWerkzeug('schacht');
      }} /><Knopf aktion={() => { /* Verlassen des Feldes speichert */ }}>Maßstab übernehmen</Knopf></section>}
      {!bild && !fehler && <p className="laden">Plan wird gezeichnet …</p>}
      {bild && <div className="planrahmen" ref={rahmen} tabIndex={0} aria-label="Lageplan">
        <div className="planblatt" ref={(x) => { if (x) x.style.width = `${zoom * 100}%`; }}>
          <canvas ref={canvas} role="img" aria-label={`Plan ${d.planName}`} />
          <svg viewBox={`0 0 ${bild.breite} ${bild.hoehe}`} onClick={tippe} data-testid="plan">
            {a.length === 2 && <line x1={a[0]!.x} y1={a[0]!.y} x2={a[1]!.x} y2={a[1]!.y} className="mass" strokeWidth={2 * e} />}
            {werkzeug === 'massstab' && a.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={6 * e} className="mass" strokeWidth={2 * e} />)}
            {p.strecken.map((s, i) => <line key={i} x1={ort(s.von).x} y1={ort(s.von).y} x2={ort(s.bis).x} y2={ort(s.bis).y} className="strecke" strokeWidth={4 * e} />)}
            {p.anschluesse.map((q, i) => <rect key={i} x={q.x - 5 * e} y={q.y - 5 * e} width={10 * e} height={10 * e} className="anschluss" strokeWidth={2 * e} />)}
            {p.schaechte.map((s) => <g key={s.name}><circle cx={s.x} cy={s.y} r={8 * e} className={s.name === start && werkzeug === 'schacht' ? 'schacht aktiv' : 'schacht'} strokeWidth={3 * e} /><text x={s.x + 11 * e} y={s.y - 9 * e} fontSize={14 * e} strokeWidth={4 * e}>{s.name}</text></g>)}
          </svg>
        </div></div>}
      {p.strecken.length > 0 && <section className="karte"><h3>Gemessen</h3>
        <ul className="schlicht">{p.strecken.map((s, i) => <li key={i} className="zeile"><span>{s.von} bis {s.bis}</span><span className="betrag">{zahl(laengen[i] || null)} m, {anzahl(p.anschluesse.filter((x) => x.strecke === i).length, 'Anschluss', 'Anschlüsse')}</span></li>)}</ul>
        <p>Zusammen {gesamt.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m. Gemessen wird waagerecht von Schachtmitte zu Schachtmitte, so genau wie Sie tippen.</p>
        <Knopf art="haupt" aktion={async () => { const x = await speichere({ haltungen: planAlsHaltungen(p, d.stand.haltungen, () => crypto.randomUUID()) }); if (x) setFehler(x); else gehe(`/projekt/${d.id}/haltungen`); }}>Als Haltungen übernehmen</Knopf>
      </section>}
      {bild && bild.seiten > 1 && <label>Seite<select value={p.seite} onChange={(x) => { setVoriger(null); setPunkte([]); setWerkzeug('massstab'); void plan({ ...PLAN_LEER, seite: Number(x.target.value) }); }}>{Array.from({ length: bild.seiten }, (_, i) => <option key={i} value={i + 1}>{i + 1} von {bild.seiten}</option>)}</select></label>}
      {wahl('Anderen Plan laden')}
    </>
  );
}
