/// <reference lib="webworker" />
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

export {};
