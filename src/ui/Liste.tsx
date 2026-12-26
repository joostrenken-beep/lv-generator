import { dienst } from '../speicher/client.ts';
import { anzahl, gehe, geld, monat, PHASE, PREISART, useDaten } from './hilfen.ts';
import { Hinweis, Knopf } from './teile.tsx';

export function Liste() {
  const { wert: lvs, fehler } = useDaten(() => dienst.listeLvs(), []);
  if (fehler) return <Hinweis art="fehler">{fehler}</Hinweis>;
  if (!lvs) return <p className="laden">Daten werden geladen …</p>;
  if (lvs.length === 0)
    return (
      <section className="leer">
        <h2>Noch keine LVs vorhanden</h2>
        <p>Lesen Sie eine GAEB-Datei (X83, X84 oder X86) oder ein PDF ein. Zum Ausprobieren gibt es erfundene Beispieldateien.</p>
        <Knopf art="haupt" aktion={() => gehe('/import')}>LV einlesen</Knopf>
      </section>
    );
  const projekte = [...new Set(lvs.map((l) => l.projekt))];
  return (
    <>
      {projekte.map((p) => {
        const eigene = lvs.filter((l) => l.projekt === p);
        return (
          <section key={p}>
            <h2>{p}</h2>
            <p className="neben">{[eigene[0]!.ort, eigene[0]!.massnahmenart].filter(Boolean).join(' · ')}</p>
            <ul className="lvs">
              {eigene.map((l) => (
                <li key={l.id}><a href={`#/lv/${l.id}`}>
                  <span className="titel">{l.bezeichnung}</span>
                  <span className="neben">{PHASE[l.phase]} · {anzahl(l.anzahl, 'Position', 'Positionen')}{l.preisart !== 'ohne' && ` · ${PREISART[l.preisart]}, Stand ${monat(l.preisstand)}`}</span>
                  <span className="zeile">
                    {l.preisart === 'ohne' ? <span className="neben">ohne Preise</span> : <b className="betrag">{geld(l.summeGerechnet)}</b>}
                    {l.fehler > 0 ? <span className="marke fehler">{l.fehler} Fehler</span> : l.warnungen > 0 ? <span className="marke warnung">{anzahl(l.warnungen, 'Warnung', 'Warnungen')}</span> : <span className="marke gut">ohne Befund</span>}
                  </span>
                </a></li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
