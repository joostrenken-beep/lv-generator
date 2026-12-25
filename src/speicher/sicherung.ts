import { Datenfehler } from './fehler.ts';

/*
 * Aufbau der Sicherungsdatei: Kennung (8) | Salz (16) | IV (12) | Daten.
 * Daten: gzip, dann AES-256-GCM. Schlüssel: PBKDF2-SHA-256 aus dem Passwort.
 */
const KENNUNG = new TextEncoder().encode('LVGSICH1');
const RUNDEN = 600_000;
export const MIN_PASSWORT = 10;

async function schluessel(passwort: string, salz: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const roh = await crypto.subtle.importKey('raw', new TextEncoder().encode(passwort.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salz, iterations: RUNDEN }, roh, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const durch = async (daten: Uint8Array<ArrayBuffer>, strom: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([daten]).stream().pipeThrough(strom)).arrayBuffer());

export async function verschluessele(daten: Uint8Array<ArrayBuffer>, passwort: string): Promise<Uint8Array<ArrayBuffer>> {
  if (passwort.length < MIN_PASSWORT) throw new Datenfehler(`Das Passwort muss mindestens ${MIN_PASSWORT} Zeichen lang sein.`);
  const salz = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const klein = await durch(daten, new CompressionStream('gzip'));
  const geheim = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: KENNUNG }, await schluessel(passwort, salz), klein);
  return new Uint8Array(await new Blob([KENNUNG, salz, iv, geheim]).arrayBuffer());
}

export async function entschluessele(datei: Uint8Array<ArrayBuffer>, passwort: string): Promise<Uint8Array<ArrayBuffer>> {
  if (datei.length < 52 || KENNUNG.some((b, i) => datei[i] !== b)) throw new Datenfehler('Das ist keine Sicherungsdatei des LV-Generators.');
  let klein: ArrayBuffer;
  try {
    klein = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: datei.slice(24, 36), additionalData: KENNUNG }, await schluessel(passwort, datei.slice(8, 24)), datei.slice(36));
  } catch {
    throw new Datenfehler('Das Passwort ist falsch oder die Sicherungsdatei ist beschädigt.');
  }
  return durch(new Uint8Array(klein), new DecompressionStream('gzip'));
}
