/// <reference lib="webworker" />
import sqlite3InitModule, { type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { ImportFehler } from '../kern/typen.ts';
import { type Ablage, Dienst, speicherAblage } from './dienst.ts';
import { Datenfehler } from './fehler.ts';

// Die Content-Security-Policy der Seite gilt nicht für Hintergrundprozesse. Deshalb hier
// zusätzlich: nur eigene Adresse, keine anderen Verbindungswege.
const urspruenglich = self.fetch.bind(self);
self.fetch = (ziel, opt) => {
  const url = new URL(ziel instanceof Request ? ziel.url : String(ziel), self.location.href);
  if (url.origin !== self.location.origin) throw new Error('Verbindung zu fremdem Server gesperrt.');
  return urspruenglich(ziel, opt);
};
for (const weg of ['XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'importScripts'])
  Object.defineProperty(self, weg, { value: undefined, configurable: false, writable: false });

const DATEI = '/lv.db';

const GESPERRT = 'Der Datenspeicher ist gesperrt. Vermutlich ist die App noch in einem anderen Tab oder Fenster geöffnet. Bitte schließen Sie es und laden Sie die App neu.';

/**
 * Nur ein Tab darf den Speicher nutzen. Die Sperre hält, bis dieser Hintergrundprozess endet.
 * Kurz wiederholen, weil beim Neuladen der alte Prozess noch einen Moment leben kann.
 */
async function sperreFuerDiesenTab(): Promise<void> {
  for (let versuch = 0; versuch < 10; versuch++) {
    const erhalten = await new Promise<boolean>((fertig, nein) => {
      navigator.locks.request('lv-ablage', { ifAvailable: true }, (sperre) => {
        fertig(sperre !== null);
        return sperre ? new Promise(() => { /* nie freigeben */ }) : undefined;
      }).catch(nein);
    });
    if (erhalten) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Datenfehler(GESPERRT);
}

async function waehleAblage(sqlite3: Sqlite3Static): Promise<Ablage> {
  if (!('FileSystemSyncAccessHandle' in self) || !navigator.storage?.getDirectory) return speicherAblage(sqlite3);
  // Privates Surfen: Zugriff wird verweigert, dann nur flüchtig arbeiten (Oberfläche warnt).
  try { await navigator.storage.getDirectory(); } catch { return speicherAblage(sqlite3); }
  await sperreFuerDiesenTab();
  let pool;
  try {
    pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'lv-ablage', initialCapacity: 6 });
  } catch {
    throw new Datenfehler(GESPERRT);
  }
  return {
    dauerhaft: true,
    oeffne: () => new pool.OpfsSAHPoolDb(DATEI),
    ersetze: async (inhalt) => { await pool.importDb(DATEI, inhalt); },
    sichereKopie: async (name, inhalt) => { await pool.reserveMinimumCapacity(8); await pool.importDb(`/${name}.db`, inhalt); },
  };
}

const bereit = (async () => {
  const sqlite3 = await sqlite3InitModule();
  const dienst = new Dienst(sqlite3, await waehleAblage(sqlite3));
  await dienst.starte();
  return dienst;
})();
bereit.catch(() => { /* wird bei der ersten Anfrage gemeldet */ });

export interface Anfrage { nr: number; methode: string; args: unknown[] }
export type Antwort = { nr: number; ok: true; wert: unknown } | { nr: number; ok: false; text: string };

// Nacheinander abarbeiten, damit sich z. B. Import und Wiederherstellung nie überschneiden.
let kette: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<Anfrage>) => {
  const { nr, methode, args } = e.data;
  kette = kette.then(async () => {
    let antwort: Antwort;
    try {
      const dienst = await bereit as unknown as Record<string, (...a: unknown[]) => unknown>;
      antwort = { nr, ok: true, wert: await dienst[methode]!(...args) };
    } catch (f) {
      const bekannt = f instanceof Datenfehler || f instanceof ImportFehler;
      const text = f instanceof Error ? f.message : String(f);
      antwort = { nr, ok: false, text: bekannt ? text : /quota|SQLITE_FULL|disk is full/i.test(text) ? 'Der Speicherplatz auf dem Gerät reicht nicht aus.' : `Unerwarteter Fehler: ${text}` };
    }
    self.postMessage(antwort);
  });
};

// Die eingebundenen Module laden asynchron; vorher eintreffende Nachrichten gingen verloren.
// Erst nach diesem Zeichen schickt die Oberfläche Anfragen.
self.postMessage('bereit');
