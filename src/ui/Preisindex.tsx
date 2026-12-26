import { useState } from 'react';
import { dienst } from '../speicher/client.ts';
import type { Preiseinstellung } from '../speicher/katalog.ts';
import { anzahl, fehlertext, gibAus, useDaten } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

const VORLAGE = '\uFEFFReihe;Basisjahr;Jahr;Quartal;Wert\r\nBEISPIEL ERFUNDEN Ortskanäle;2021;2024;1;100,0\r\nBEISPIEL ERFUNDEN Ortskanäle;2021;2024;2;101,0\r\n';

export function Preisindex() {
  const { wert: e, neu } = useDaten(() => dienst.preiseinstellung(), []);
  const [text, setText] = useState<{ art: 'gut' | 'fehler'; t: string } | null>(null);
  if (!e) return null;
  const setze = async (n: Partial<Preiseinstellung>) => {
    const x = { medianart: e.medianart, ziel: e.zielFest ? e.ziel : '', standard: e.standard, zuordnung: e.zuordnung, ...n };
    await dienst.aenderePreiseinstellung(x);
    neu();
  };
  const jahr = new Date().getFullYear();
  const wahl = (leer: string) => <><option value="">{leer}</option>{e.reihen.map((r) => <option key={r.name}>{r.name}</option>)}</>;
  return (
    <section className="karte">
      <h3>Preisauswertung und Preisindex</h3>
      <div className="formular">
        <label>Median bilden aus<select value={e.medianart} onChange={(x) => setze({ medianart: x.target.value as 'projekt' | 'alle' })}>
          <option value="projekt">einem Wert je Projekt (Auftrag, sonst Median der Angebote)</option><option value="alle">allen Angebots- und Auftragspreisen</option></select></label>
        <label>Hochrechnen auf<select value={e.zielFest ? e.ziel : ''} onChange={(x) => setze({ ziel: x.target.value })}><option value="">heute</option>
          {Array.from({ length: 24 }, (_, i) => `${jahr + 1 - Math.floor(i / 4)}-Q${4 - (i % 4)}`).map((q) => <option key={q} value={q}>{q.slice(6)}. Quartal {q.slice(0, 4)}</option>)}</select></label>
      </div>
      <p>Mit einer Indextabelle rechnet die App ältere Preise auf den gewünschten Preisstand hoch. Ohne Tabelle zeigt sie die Originalpreise.</p>
      {e.reihen.length > 0 && <>
        <ul>{e.reihen.map((r) => <li key={r.name}>{r.name}: {anzahl(r.n, 'Wert', 'Werte')}, {r.von.replace('-Q', '/')} bis {r.bis.replace('-Q', '/')}</li>)}</ul>
        <div className="formular"><label>Reihe für alle Leistungsbereiche<select value={e.standard} onChange={(x) => setze({ standard: x.target.value })}>{wahl('keine Hochrechnung')}</select></label></div>
        {e.reihen.length > 1 && <details><summary className="auf">Abweichende Reihe je Leistungsbereich</summary><div className="formular">
          {e.bereiche.map((b) => <label key={b}>{b}<select value={e.zuordnung[b] ?? ''} onChange={(x) => setze({ zuordnung: { ...e.zuordnung, [b]: x.target.value } })}>{wahl('wie oben')}</select></label>)}</div></details>}
      </>}
      {text && <Hinweis art={text.art}>{text.t}</Hinweis>}
      <label className="dateiwahl"><input type="file" onChange={async (x) => {
        const f = x.target.files?.[0]; x.target.value = '';
        if (!f) return;
        try {
          const b = await f.arrayBuffer();
          let t: string;
          // Excel speichert CSV oft in der Windows-Zeichenkodierung.
          try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); }
          setText({ art: 'gut', t: `${anzahl(await dienst.importiereIndex(t), 'Indexwert', 'Indexwerte')} übernommen.` }); neu();
        } catch (y) { setText({ art: 'fehler', t: fehlertext(y) }); }
      }} /><span className="knopf">Indextabelle laden (CSV)</span></label>
      <div className="reihe">
        <Knopf art="text" aktion={() => gibAus('Preisindex_Vorlage.csv', new TextEncoder().encode(VORLAGE), 'text/csv')}>Vorlage speichern</Knopf>
        {e.reihen.length > 0 && <Knopf art="text" aktion={async () => { await dienst.loescheIndex(); setText(null); neu(); }}>Alle Indexwerte entfernen</Knopf>}
      </div>
      <small>Auswertungsregeln: {e.regelstatus}.</small>
    </section>
  );
}
