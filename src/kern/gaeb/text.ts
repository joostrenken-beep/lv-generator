import type { Bieterangabe } from '../typen.ts';
import { elemente, kind, type Knoten } from './xmlbaum.ts';

const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'table', 'tr', 'Text', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** Merkzeichen hinter einem Textfeld: geht der Satz danach weiter, entfällt der Blockumbruch. */
const FELDENDE = '\u0001';

export interface TextErgebnis {
  text: string;
  bieterangaben: Bieterangabe[];
  bilder: number;
}

/** Nur Anführungszeichen, Punkte, Striche: vom AVA-Programm gesetzter Platzhalter, keine Antwort. */
const PLATZHALTER = /^[\s'"‚‘’„“”.…_-]*$/;

/**
 * Wandelt formatierten GAEB-Text in reinen Text mit Zeilenumbrüchen.
 * Texte des Ausschreibenden stehen im Fließtext, Bieterfelder als „[Bieterangabe a]“.
 */
export function leseText(k: Knoten | undefined): TextErgebnis {
  const bieterangaben: Bieterangabe[] = [];
  let bilder = 0;
  let aus = '';
  const umbruch = () => { if (aus && !aus.endsWith('\n')) aus += '\n'; };

  const geh = (n: Knoten): void => {
    for (const x of n.inhalt) {
      if (typeof x === 'string') {
        const s = x.replace(/\s+/g, ' ');
        // Reine Einrückung zwischen Blöcken ist kein Text.
        if (s === ' ' && (aus === '' || aus.endsWith('\n'))) continue;
        aus += s;
      } else if (x.name === 'br') {
        aus += '\n';
      } else if (x.name === 'image' || x.name === 'img') {
        bilder++;
      } else if (x.name === 'TextComplement') {
        const teil = (name: string) => leseText(kind(x, name)).text;
        const vortext = teil('ComplCaption'), nachtext = teil('ComplTail');
        const zahl = (kind(x, 'ComplBodyDec') ?? kind(x, 'ComplBodyInt'))?.attr.Value ?? '';
        const inhalt = teil('ComplBody') || zahl;
        // Felder stehen im Satz, auch wenn die Datei sie zwischen zwei Textblöcke setzt.
        // Endete davor ein Satz, bleibt der Absatz erhalten.
        aus = aus.replace(/([^.!?;])\n$/, '$1 ');
        if (x.attr.Kind?.toLowerCase() === 'bidder') {
          const kennung = x.attr.MarkLbl?.trim() || String(bieterangaben.length + 1);
          bieterangaben.push({ kennung, vortext, nachtext, antwort: PLATZHALTER.test(inhalt) ? '' : inhalt });
          aus += [vortext, `[Bieterangabe ${kennung}]`, nachtext].filter(Boolean).join(' ');
        } else {
          aus += [vortext, inhalt, nachtext].filter(Boolean).join(' ');
        }
        aus += FELDENDE;
      } else if (x.name === 'td' || x.name === 'th') {
        geh(x);
        aus += '\t';
      } else if (BLOCK.has(x.name)) {
        umbruch();
        geh(x);
        umbruch();
      } else {
        geh(x);
      }
    }
  };
  if (k) geh(k);
  aus = aus
    .replace(/\u0001\s*(?=[a-zäöüß,.;:)])/g, (m, i: number, ganz: string) => (/[,.;:)]/.test(ganz[i + m.length] ?? '') ? '' : ' '))
    .replaceAll(FELDENDE, ' ');
  const text = aus.split('\n').map((z) => z.replace(/ +/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, bieterangaben, bilder };
}

/** Name1 bis Name4 bzw. Name aus einem Adressblock. */
export function leseName(partei: Knoten | undefined): string {
  const adr = kind(partei, 'Address') ?? partei;
  if (!adr) return '';
  return elemente(adr).filter((x) => /^Name[1-4]?$/.test(x.name)).map((x) => leseText(x).text).filter(Boolean).join(' ');
}
