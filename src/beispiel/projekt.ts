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

/** Erfundene kombinierte Maßnahme: 2 Haltungen offene Bauweise, 3 Haltungen Schlauchliner, 1 Haltung Reparatur. */
export const BEISPIEL_KOMBI: Stand = {
  ...STAND_LEER,
  haltungen: [
    h(1, '40', '250', '2', '2.2', '2'), h(2, '45.5', '250', '2.2', '2.4', '3'),
    { ...h(3, '62', '300', '', '', '6'), werkstoff: 'Beton', verfahren: 'Schlauchliner', schaden: 'Längsrisse', stillgelegt: '1' },
    { ...h(4, '48.5', '300', '', '', '4'), werkstoff: 'Beton', verfahren: 'Schlauchliner', schaden: 'Korrosion', kurzliner: '1' },
    { ...h(5, '35', '600', '', '', '0'), werkstoff: 'Beton', verfahren: 'Schlauchliner', profil: 'Eiprofil', schaden: 'Undichte Muffen' },
    { ...h(6, '54', '250', '', '', '3'), verfahren: 'Reparatur', schaden: 'Einzelne Risse', kurzliner: '3', manschetten: '2' },
  ],
  antworten: {
    ...BEISPIEL_STAND.antworten, grundwasser: 'nein', grundwasserstand: null, leitungen: '2', lose_sanierung: 'ja',
    vorarbeiten: ['Einragende Anschlüsse', 'Wurzeln'], einragend: '2', wurzel_laenge: '12', kalibrieren: 'ja', san_vorflut: 'ja', unzugaenglich: '1', arbeitszeit: 'tagsüber', anwohnerschutz: ['Geruch'],
    liner_art: 'GFK-Schlauchliner UV', altrohrzustand: 'Zustand II', liner_grundwasser: 'ja', liner_grundwasser_hoehe: '1.5', liner_statik: 'Nachweis durch Bieter', anschluss_anbindung: 'Hutprofil', materialprobe: 'ja',
    schacht_san: ['Abdichtung', 'Beschichtung'], schacht_san_zahl: '3', schacht_san_dn: '1000', schacht_san_tiefe: '2.5', san_dicht: 'ja',
  },
};
