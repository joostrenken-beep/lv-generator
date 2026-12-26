import type { Dez } from './zahl.ts';

export type Phase = '81' | '82' | '83' | '84' | '85' | '86' | 'pdf';

export type Positionsart = 'normal' | 'grund' | 'alternativ' | 'bedarf' | 'zuschlag' | 'stundenlohn';

export const POSITIONSART_NAME: Record<Positionsart, string> = {
  normal: 'Normalposition',
  grund: 'Grundposition',
  alternativ: 'Alternativposition',
  bedarf: 'Bedarfsposition',
  zuschlag: 'Zuschlagsposition',
  stundenlohn: 'Stundenlohnposition',
};

/** fehler: Daten unvollständig oder falsch · warnung: bitte prüfen · hinweis: zur Kenntnis */
export type Schwere = 'fehler' | 'warnung' | 'hinweis';

export interface Meldung {
  schwere: Schwere;
  /** Fester Schlüssel. Nur dieser gelangt in den Diagnosebericht. */
  code: string;
  /** Klartext für die Oberfläche; darf Inhalte aus dem LV nennen. */
  text: string;
  oz?: string;
  zeile?: number;
}

export interface Bieterangabe {
  kennung: string;
  vortext: string;
  nachtext: string;
  antwort: string;
}

export interface Position {
  oz: string;
  kurztext: string;
  langtext: string;
  menge: Dez | null;
  einheit: string;
  ep: Dez | null;
  gp: Dez | null;
  art: Positionsart;
  pauschal: boolean;
  /** Zählt der Gesamtpreis in Titel- und Gesamtsumme? */
  inSumme: boolean;
  /** Verbindet Grund- und zugehörige Alternativpositionen. */
  grundgruppe: string | null;
  nachlassProzent: Dez | null;
  bieterangaben: Bieterangabe[];
  zeile?: number;
  /** Seite im PDF */
  seite?: number;
}

export interface Gliederung {
  oz: string;
  bezeichnung: string;
  istLos: boolean;
  /** Hinweistexte, die vor den Positionen dieser Gliederung stehen. */
  hinweise: string[];
  /** Im Dokument angegebene Summe, falls vorhanden. */
  summe: Dez | null;
  untergliederung: Gliederung[];
  positionen: Position[];
}

export interface LvDokument {
  phase: Phase;
  version: string;
  projektname: string;
  lvBezeichnung: string;
  ort: string;
  bieter: string;
  /** Datum der Datei (JJJJ-MM-TT), nur als Vorschlag für den Preisstand. */
  datum: string;
  waehrung: string;
  vorbemerkungen: string[];
  gliederung: Gliederung[];
  summe: Dez | null;
  meldungen: Meldung[];
}

export interface FlachePosition {
  position: Position;
  /** Von oben nach unten, z. B. Los, Titel, Untertitel. */
  pfad: Gliederung[];
}

export function* flach(gl: Gliederung[], pfad: Gliederung[] = []): Generator<FlachePosition> {
  for (const g of gl) {
    const p = [...pfad, g];
    for (const position of g.positionen) yield { position, pfad: p };
    yield* flach(g.untergliederung, p);
  }
}

/** Fehler mit deutscher Meldung für den Nutzer und Code für den Diagnosebericht. */
export class ImportFehler extends Error {
  code: string;
  zeile?: number;
  constructor(code: string, text: string, zeile?: number) {
    super(text);
    this.name = 'ImportFehler';
    this.code = code;
    this.zeile = zeile;
  }
}
