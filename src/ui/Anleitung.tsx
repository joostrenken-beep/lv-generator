import { useState } from 'react';
import { ANLEITUNG, ANLEITUNG_SCHLUSS } from '../kern/anleitung.ts';
import { fehlertext, gibAus } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

export function Anleitung() {
  const [datei, setDatei] = useState<Uint8Array<ArrayBuffer> | null>(null), [fehler, setFehler] = useState('');
  return (
    <div className="anleitung"><a className="zurueck" href="#/mehr">Mehr</a><h2>Kurzanleitung</h2>
      {ANLEITUNG.map((a) => <section className="karte" key={a.titel}><h3>{a.titel}</h3><ol>{a.punkte.map((p) => <li key={p}>{p}</li>)}</ol></section>)}
      <p><b>{ANLEITUNG_SCHLUSS}</b></p>
      {datei ? <Knopf art="haupt" aktion={() => gibAus('LV-Generator_Kurzanleitung.pdf', datei, 'application/pdf')}>PDF speichern oder teilen</Knopf>
        : <Knopf aktion={async () => { setFehler(''); try { setDatei(await (await import('../kern/ausgabe/anleitungPdf.ts')).schreibeAnleitung()); } catch (e) { setFehler(fehlertext(e)); } }}>Als PDF erstellen</Knopf>}
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}</div>
  );
}
