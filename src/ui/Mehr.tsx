import { useState } from 'react';
import { dienst } from '../speicher/client.ts';
import { MIN_PASSWORT } from '../speicher/sicherung.ts';
import { datum, fehlertext, gibAus, leseDatei, useDaten } from './hilfen.ts';
import { Langtextvorlagen } from './Langtextvorlagen.tsx';
import { Copilotbegriffe, Normverweise, Produktnamen } from './Pruefeinstellungen.tsx';
import { Preisindex } from './Preisindex.tsx';
import { Preisannahmen, Regelwerte } from './Regelwerte.tsx';
import { Hinweis, Knopf } from './teile.tsx';

export function Mehr({ geaendert }: { geaendert: () => void }) {
  return <><h2>Sicherung und Einstellungen</h2><p><a className="knopf" href="#/anleitung">Kurzanleitung</a></p><Sichern geaendert={geaendert} /><Wiederherstellen geaendert={geaendert} /><Regelwerte /><Preisannahmen /><Langtextvorlagen /><Preisindex /><Produktnamen /><Copilotbegriffe /><Normverweise /><Schemata /><Info /></>;
}

function Sichern({ geaendert }: { geaendert: () => void }) {
  const { wert: s, neu } = useDaten(() => dienst.status(), []);
  const [p1, setP1] = useState(''), [p2, setP2] = useState('');
  const [fehler, setFehler] = useState(''), [fertig, setFertig] = useState<'frage' | 'ja' | ''>('');
  return (
    <section className="karte">
      <h3>Sicherung erstellen</h3>
      <p>Letzte Sicherung: {s?.letzteSicherung ? datum(s.letzteSicherung) : 'noch keine'}{s?.ungesichert && '. Es gibt ungesicherte Änderungen.'}</p>
      <form className="formular" onSubmit={(e) => e.preventDefault()}>
        <label>Passwort (mindestens {MIN_PASSWORT} Zeichen)<input type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></label>
        <label>Passwort wiederholen<input type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></label>
        <small>Ohne dieses Passwort lässt sich die Sicherung nicht öffnen. Es kann nicht zurückgesetzt werden.</small>
        {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
        <Knopf art="haupt" disabled={p1.length < MIN_PASSWORT} aktion={async () => {
          setFehler(''); setFertig('');
          if (p1 !== p2) return setFehler('Die beiden Passwörter stimmen nicht überein.');
          try {
            const heute = new Date().toISOString().slice(0, 10);
            if (await gibAus(`LV-Sicherung_${heute}.lvsicherung`, await dienst.sichere(p1)) !== 'abgebrochen') setFertig('frage');
          } catch (e) { setFehler(fehlertext(e)); }
        }}>Sicherungsdatei erstellen</Knopf>
      </form>
      {fertig === 'frage' && <Hinweis art="warnung"><p>Ist die Sicherungsdatei gespeichert?</p>
        <Knopf aktion={async () => { await dienst.bestaetigeSicherung(); setP1(''); setP2(''); setFertig('ja'); neu(); geaendert(); }}>Ja, Datei ist gespeichert</Knopf></Hinweis>}
      {fertig === 'ja' && <Hinweis art="gut">Die Sicherung ist vermerkt.</Hinweis>}
    </section>
  );
}

function Wiederherstellen({ geaendert }: { geaendert: () => void }) {
  const [datei, setDatei] = useState<{ name: string; bytes: Uint8Array<ArrayBuffer> } | null>(null);
  const [pass, setPass] = useState(''), [fehler, setFehler] = useState(''), [ok, setOk] = useState(false);
  return (
    <section className="karte">
      <h3>Sicherung wiederherstellen</h3>
      <label className="dateiwahl"><input type="file" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setDatei(await leseDatei(f)); setOk(false); setFehler(''); } }} />
        <span className="knopf">Sicherungsdatei auswählen</span></label>
      {datei && <form className="formular" onSubmit={(e) => e.preventDefault()}>
        <p className="umbruch">{datei.name}</p>
        <label>Passwort der Sicherung<input type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
        <Hinweis art="warnung">Alle Daten, die jetzt in der App sind, werden durch die Sicherung ersetzt.</Hinweis>
        {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
        <Knopf art="gefahr" disabled={!pass} aktion={async () => {
          setFehler('');
          try { await dienst.stelleWiederHer(datei.bytes, pass); setOk(true); setDatei(null); setPass(''); geaendert(); } catch (e) { setFehler(fehlertext(e)); }
        }}>Daten ersetzen</Knopf>
      </form>}
      {ok && <Hinweis art="gut">Die Sicherung wurde wiederhergestellt.</Hinweis>}
    </section>
  );
}

function Schemata() {
  const { wert: namen, neu } = useDaten(() => dienst.schemata(), []);
  const [fehler, setFehler] = useState('');
  return (
    <section className="karte">
      <h3>GAEB-Schemadateien</h3>
      <p>Mit den offiziellen Schemadateien prüft die App, ob eine GAEB-Datei formal richtig ist. Sie finden sie auf gaeb.de unter Service, Downloads, GAEB-Datenaustausch. Für die Ausgabe brauchen Sie bei Version 3.3 das „Paket Leistungsverzeichnis“. Das ZIP können Sie direkt laden.</p>
      {!!namen?.length && <ul>{namen.map((n) => <li key={n} className="umbruch">{n}</li>)}</ul>}
      {fehler && <Hinweis art="fehler">{fehler}</Hinweis>}
      <label className="dateiwahl"><input type="file" multiple onChange={async (e) => {
        const f = [...(e.target.files ?? [])]; e.target.value = ''; setFehler('');
        try { await dienst.speichereSchemata((await Promise.all(f.map(leseDatei))).map((d) => ({ name: d.name, inhalt: d.bytes }))); neu(); } catch (x) { setFehler(fehlertext(x)); }
      }} /><span className="knopf">Schemadateien laden</span></label>
      {!!namen?.length && <Knopf art="text" aktion={async () => { await dienst.loescheSchemata(); neu(); }}>Alle Schemadateien entfernen</Knopf>}
    </section>
  );
}

const Info = () => (
  <section className="karte">
    <h3>Über diese App</h3>
    <p>Stand: Import von GAEB-Dateien und PDF, Suche und Preisauswertung, neue LVs für Kanalbau und Kanalsanierung, Prüfbericht, Ausgabe als X83, Excel, Word und PDF. LVs, Preise und Projekte bleiben auf diesem Gerät; die App baut keine Verbindung zu anderen Servern auf und nutzt selbst keine KI. Die Copilot-Brücke stellt nur Text zum Kopieren bereit.</p>
    <p>Ergebnisse sind Entwürfe. Die fachliche und vergaberechtliche Prüfung bleibt beim Ingenieur.</p>
  </section>
);
