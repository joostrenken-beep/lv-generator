import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { dienst } from '../speicher/client.ts';
import { Anleitung } from './Anleitung.tsx';
import { Detail } from './Detail.tsx';
import { speichereVorAntippen, useDaten, usePfad } from './hilfen.ts';
import { Import } from './Import.tsx';
import { Katalogposition } from './Katalog.tsx';
import { Gruppen, Suche } from './Suche.tsx';
import { Liste } from './Liste.tsx';
import { Mehr } from './Mehr.tsx';
import { ProjektAnsicht, Projekte } from './Projekt.tsx';
import './stil.css';
import { Hinweis, Knopf } from './teile.tsx';

// Neue Fassung nicht mitten in der Arbeit laden, sondern anbieten.
let zeigeNeu: () => void = () => {};
const aktualisiere = registerSW({ onNeedRefresh: () => zeigeNeu() });
void navigator.storage?.persist?.();

const TABS = [['/lvs', 'LVs'], ['/suche', 'Suche'], ['/import', 'Einlesen'], ['/neu', 'Erstellen'], ['/mehr', 'Mehr']] as const;

function App() {
  const pfad = usePfad();
  const [neueFassung, setNeueFassung] = useState(false);
  useEffect(() => { zeigeNeu = () => setNeueFassung(true); }, []);
  const { wert: s, fehler, neu } = useDaten(() => dienst.status(), [pfad]);
  const lv = pfad.match(/^\/lv\/(\d+)$/);
  const pos = pfad.match(/^\/pos\/(\d+)$/);
  const projekt = pfad.match(/^\/projekt\/(\d+)(?:\/(\w+))?(?:\/(\d+))?$/);
  const tab = projekt ? '/neu' : lv ? '/lvs' : pos || pfad === '/gruppen' ? '/suche' : pfad === '/anleitung' ? '/mehr' : pfad;
  return (
    <>
      <header><h1>LV-Generator</h1><span>Kanalbau und Kanalsanierung</span></header>
      <main>
        {neueFassung && <Hinweis><p>Eine neue Fassung der App ist verfügbar.</p><Knopf aktion={() => aktualisiere(true)}>Jetzt aktualisieren</Knopf></Hinweis>}
        {s && !s.dauerhaft && <Hinweis art="fehler">Dieser Browser speichert die Daten nicht dauerhaft. Beim Schließen gehen sie verloren. Bitte nicht im privaten Modus verwenden und den Browser aktualisieren.</Hinweis>}
        {s?.ungesichert && ((s.anzahlLvs > 0 && pfad === '/lvs') || pfad === '/neu') && <Hinweis art="warnung">Es gibt ungesicherte Änderungen. <a href="#/mehr">Sicherung erstellen</a></Hinweis>}
        {fehler ? <><Hinweis art="fehler">{fehler}</Hinweis><Knopf aktion={() => location.reload()}>App neu laden</Knopf></>
          : lv ? <Detail key={lv[1]} id={Number(lv[1])} /> : pos ? <Katalogposition key={pos[1]} id={Number(pos[1])} /> : pfad === '/suche' ? <Suche /> : pfad === '/gruppen' ? <Gruppen /> : pfad === '/import' ? <Import /> : pfad === '/neu' ? <Projekte /> : projekt ? <ProjektAnsicht key={projekt[1]} id={Number(projekt[1])} teil={projekt[2] ?? ''} nr={Number(projekt[3] ?? 0)} /> : pfad === '/anleitung' ? <Anleitung /> : pfad === '/mehr' ? <Mehr geaendert={neu} /> : <Liste />}
      </main>
      <nav aria-label="Hauptbereiche">{TABS.map(([p, n]) => <a key={p} href={`#${p}`} aria-current={tab === p ? 'page' : undefined}>{n}</a>)}</nav>
    </>
  );
}

speichereVorAntippen();
createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>);
