import { ImportFehler, type Meldung } from '../typen.ts';
import { pruefeDateiformat } from './format.ts';
import { elemente, type Knoten, leseXml } from './xmlbaum.ts';

/**
 * Bericht zur Fehlersuche ohne LV-Inhalte: nur Element- und Attributnamen, Anzahlen,
 * Meldungscodes und Zeilennummern. Keine Texte, Werte, Namen, Preise oder OZ.
 */
export function diagnosebericht(dateiname: string, bytes: Uint8Array, meldungen: Meldung[], fehler?: ImportFehler): string {
  const z: string[] = ['Diagnosebericht LV-Generator', 'Enthält keine Texte, Preise, Namen oder Ordnungszahlen aus dem LV.', ''];
  const endung = dateiname.match(/\.([A-Za-z]\d\d|xml|pdf|zip)$/i)?.[1] ?? 'andere';
  z.push(`Dateiendung: ${endung}`, `Größe: ${Math.ceil(bytes.length / 1024)} KB`);
  if (fehler) z.push(`Abbruch: ${fehler.code}${fehler.zeile ? ` (Zeile ${fehler.zeile})` : ''}`);

  let wurzel: Knoten | null = null;
  try {
    pruefeDateiformat(dateiname, bytes);
    wurzel = leseXml(bytes);
  } catch (e) {
    if (!fehler) z.push(`Abbruch: ${e instanceof ImportFehler ? e.code : 'unbekannt'}`);
  }

  const codes = new Map<string, { n: number; zeilen: number[] }>();
  for (const m of meldungen) {
    const c = codes.get(m.code) ?? { n: 0, zeilen: [] };
    c.n++;
    if (m.zeile && c.zeilen.length < 5) c.zeilen.push(m.zeile);
    codes.set(m.code, c);
  }
  z.push('', 'Meldungen:');
  if (codes.size === 0) z.push('  keine');
  for (const [code, c] of codes) z.push(`  ${code}: ${c.n}${c.zeilen.length ? ` (Zeilen ${c.zeilen.join(', ')})` : ''}`);

  if (wurzel) {
    // Namensraum nur, wenn er dem GAEB-Muster entspricht, sonst könnte er Fremdes enthalten.
    const ns = /^http:\/\/www\.gaeb\.de\/GAEB_DA_XML\/[\w./]+$/.test(wurzel.ns) ? wurzel.ns : 'abweichend';
    const pfade = new Map<string, number>();
    const geh = (k: Knoten, pfad: string): void => {
      // Verschachtelte Titel zusammenfassen, damit der Bericht kurz bleibt.
      const p = `${pfad}/${k.name}`.replace(/(\/BoQCtgy\/BoQBody)(\/BoQCtgy\/BoQBody)+/g, '$1');
      pfade.set(p, (pfade.get(p) ?? 0) + 1);
      for (const a of Object.keys(k.attr)) pfade.set(`${p}@${a}`, (pfade.get(`${p}@${a}`) ?? 0) + 1);
      elemente(k).forEach((x) => geh(x, p));
    };
    geh(wurzel, '');
    z.push('', `Namensraum: ${ns}`, '', 'Aufbau (Anzahl, Pfad):');
    for (const [p, n] of [...pfade].sort(([a], [b]) => a.localeCompare(b))) z.push(`  ${String(n).padStart(6)}  ${p}`);
  }
  return z.join('\n');
}
