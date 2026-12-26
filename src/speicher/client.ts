import type { KatalogDienst } from './katalog.ts';
import type { Anfrage, Antwort } from './worker.ts';

type Fern<T> = { [K in keyof T]: T[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never };

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const offen = new Map<number, { ja: (w: unknown) => void; nein: (e: Error) => void }>();
let nr = 0;
/** Anfragen, die vor dem Startzeichen des Hintergrundprozesses gestellt wurden. */
let wartend: Anfrage[] | null = [];

worker.onmessage = (e: MessageEvent<Antwort | 'bereit'>) => {
  if (e.data === 'bereit') {
    wartend?.forEach((a) => worker.postMessage(a));
    wartend = null;
    return;
  }
  const a = e.data, w = offen.get(a.nr);
  offen.delete(a.nr);
  if (a.ok) w?.ja(a.wert);
  else w?.nein(new Error(a.text));
};
worker.onerror = () => {
  for (const w of offen.values()) w.nein(new Error('Die Datenverarbeitung ist abgestürzt. Bitte laden Sie die App neu.'));
  offen.clear();
};

/** Alle Methoden des Datendienstes, ausgeführt im Hintergrundprozess. */
export const dienst = new Proxy({} as Fern<KatalogDienst>, {
  get: (_, methode: string) => (...args: unknown[]) =>
    new Promise((ja, nein) => {
      offen.set(++nr, { ja, nein });
      const anfrage: Anfrage = { nr, methode, args };
      if (wartend) wartend.push(anfrage);
      else worker.postMessage(anfrage);
    }),
});
