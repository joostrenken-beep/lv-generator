import { type Haltung, type Stand, STAND_LEER } from '../kern/lv/stand.ts';

const h = (nr: number, laenge: string, dn: string, tiefeAnfang: string, tiefeEnde: string, anschluesse: string): Haltung =>
  ({ id: `b${nr}`, kanal: 'Schmutzwasser', von: `S${nr}`, bis: `S${nr + 1}`, laenge, dn, werkstoff: 'Steinzeug', tiefeAnfang, tiefeEnde, anschluesse });

/** Erfundene Maßnahme: 5 Haltungen, Grundwasser, 10 Anschlüsse. */
export const BEISPIEL_STAND: Stand = {
  ...STAND_LEER,
  haltungen: [h(1, '40', '250', '2', '2.2', '2'), h(2, '45.5', '250', '2.2', '2.4', '3'), h(3, '38', '250', '2.4', '2.8', '1'), h(4, '50', '250', '2.8', '3.4', '4'), h(5, '26.5', '300', '3.4', '3.8', '0')],
  antworten: {
    ort: 'Musterstadt, Beispielstraße', system: 'Schmutzwasser', beteiligte: [], unterlagen: ['Baugrundgutachten', 'Leitungsauskünfte'],
    sperrung: 'halbseitige Sperrung', verkehr_besonders: ['Anliegerzufahrten'], besonderheiten: ['Beweissicherung'],
    art: 'Erneuerung in gleicher Trasse', altkanal: 'Ausbau', abflusslenkung: 'ja',
    boden: 'teilweise', einbauanteil: '60', schadstoffe: 'nein', grundwasser: 'ja', grundwasserstand: '2.6', wassereinleitung: 'Regenwasserkanal', verbauart: 'Verbauplatten', leitungen: '4',
    anschluesse_neu: 'ja', anschluss_laenge: '6', anschluss_dn: '150', anschluss_tiefe: '2', anschluss_bis: 'Grundstücksgrenze',
    schacht_dn: '1000', schaechte_neu: null, belag: 'Asphalt', oberbau_cm: '60', wiederherstellung: 'nur Graben', bauzeit: null,
  },
};
