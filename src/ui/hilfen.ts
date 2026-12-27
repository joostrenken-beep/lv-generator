import { useCallback, useEffect, useState } from 'react';
import { Dez, euro, menge } from '../kern/zahl.ts';

export const geld = (s: string | null) => euro(s === null ? null : new Dez(s));
export const zahl = (s: string | null) => menge(s === null ? null : new Dez(s));
export const fehlertext = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const anzahl = (n: number, eins: string, viele: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? eins : viele}`;
export const monat = (s: string) => (s ? `${s.slice(5, 7)}/${s.slice(0, 4)}` : 'unbekannt');
export const datum = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

export const PHASE: Record<string, string> = { 83: 'X83 Ausschreibung', 84: 'X84 Angebot', 86: 'X86 Auftrag', pdf: 'PDF' };
export const PREISART: Record<string, string> = { angebot: 'Angebot', auftrag: 'Auftrag', schaetzung: 'Eigene Schätzung', ohne: 'Ohne Preise' };

export function useDaten<T>(lade: () => Promise<T>, abh: unknown[]): { wert?: T; fehler?: string; neu: () => void } {
  const [z, setZ] = useState<{ wert?: T; fehler?: string }>({});
  const [n, setN] = useState(0);
  useEffect(() => {
    let aktuell = true;
    lade().then((wert) => aktuell && setZ({ wert }), (e) => aktuell && setZ({ fehler: fehlertext(e) }));
    return () => { aktuell = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...abh, n]);
  return { ...z, neu: useCallback(() => setN((x) => x + 1), []) };
}

export function usePfad(): string {
  const [p, setP] = useState(location.hash.slice(1) || '/lvs');
  useEffect(() => {
    const f = () => { setP(location.hash.slice(1) || '/lvs'); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return p;
}
export const gehe = (pfad: string) => { location.hash = pfad; };

export const leseDatei = async (f: File) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });

/**
 * Auf dem Handy behält ein Textfeld den Fokus, wenn man einen Knopf oder ein Häkchen antippt. Es würde dann erst nach
 * der Aktion speichern oder gar nicht. Deshalb vor jedem Antippen außerhalb des Felds den Fokus lösen.
 */
export function speichereVorAntippen(): void {
  document.addEventListener('pointerup', (e) => {
    const feld = document.activeElement, ziel = e.target;
    if (!(feld instanceof HTMLInputElement || feld instanceof HTMLTextAreaElement) || !(ziel instanceof Element)) return;
    if (ziel !== feld && ziel.closest('button, a, summary, label, input, select, textarea') && !ziel.closest('label')?.contains(feld)) feld.blur();
  }, true);
}

/** Teilen-Dialog, wo möglich, sonst Download. */
export async function gibAus(name: string, inhalt: Uint8Array<ArrayBuffer>, typ = 'application/octet-stream'): Promise<'geteilt' | 'geladen' | 'abgebrochen'> {
  const datei = new File([inhalt], name, { type: typ });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei] });
      return 'geteilt';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'abgebrochen';
    }
  }
  const url = URL.createObjectURL(datei);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'geladen';
}
