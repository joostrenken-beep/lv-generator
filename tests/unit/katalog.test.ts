import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BEISPIEL_LV, gaebXml } from '../../src/beispiel/generator.ts';
import { importiereGaeb } from '../../src/kern/gaeb/importer.ts';
import { ordneEin, tiefenstufe } from '../../src/kern/katalog/einordnung.ts';
import { type Kandidat, schlageVor, unterschiede } from '../../src/kern/katalog/gruppierung.ts';
import { leseRegeln } from '../../src/kern/katalog/regeln.ts';
import { type Preis, werteAus } from '../../src/kern/preise/auswertung.ts';
import { leseIndexCsv, quartalAus, rechneFaktor } from '../../src/kern/preise/index.ts';
import type { Gliederung } from '../../src/kern/typen.ts';
import { Dez } from '../../src/kern/zahl.ts';

const yaml = readFileSync('regeln/merkmale.yaml', 'utf8');
const regeln = leseRegeln(yaml);
const ein = (kurztext: string, langtext = '', einheit = 'm', pfad: string[] = []) => ordneEin({ kurztext, langtext, einheit, art: 'normal', pfad }, regeln);

describe('Einordnung', () => {
  it('ordnet das Beispiel-LV den Leistungsbereichen zu', () => {
    const d = importiereGaeb('b.x86', new TextEncoder().encode(gaebXml(BEISPIEL_LV, '86')));
    const aus: string[] = [];
    const geh = (g: Gliederung, pfad: string[]) => { const n = [...pfad, g.bezeichnung]; g.positionen.forEach((p) => aus.push(ordneEin({ ...p, pfad: n }, regeln).bereich)); g.untergliederung.forEach((u) => geh(u, n)); };
    d.gliederung.forEach((g) => geh(g, []));
    expect(aus).toEqual(['Baustelleneinrichtung', 'Verkehrssicherung', 'Oberflächenaufbruch', 'Erdarbeiten', 'Verbau', 'Verbau', 'Wasserhaltung', 'Erdarbeiten', 'Rohrleitungen', 'Schächte', 'Anschlussleitungen', '',
      'Vorarbeiten Sanierung', 'Schlauchlining', 'Schlauchlining', 'Stundenlohnarbeiten', 'Stundenlohnarbeiten']);
  });
  it('liest Merkmale', () => {
    expect(ein('Rohr Steinzeug DN 250 verlegen', 'Boden: Homogenbereich B1, Tiefe über 1,75 bis 3,50 m').merkmale).toEqual({ Nennweite: 'DN 250', Tiefenstufe: 'über 1,75 bis 3,50 m', Werkstoff: 'Steinzeug', Bodenangabe: 'Homogenbereich B1' });
    expect(ein('Schlauchliner DN300', 'UV-Licht gehärtet, Wanddicke mind. 6,0 mm').merkmale).toEqual({ Nennweite: 'DN 300', Linerart: 'GFK-Schlauchliner UV', Wanddicke: '6,0 mm' });
    expect(ein('Anschluss DN 150 an DN 300').merkmale.Nennweite).toBe('DN 150 + DN 300');
    expect(ein('Eiprofil DN 400/600').merkmale.Nennweite).toBe('DN 400/600');
    expect(ein('Doppelung anbringen').merkmale.Werkstoff).toBeUndefined();
    expect(ein('Rohr aus Stahlbeton').merkmale.Werkstoff).toBe('Stahlbeton');
  });
  it.each([['Tiefe bis 3,50 m', 'bis 3,50 m'], ['Boden lösen bis 1,75 m Tiefe', 'bis 1,75 m'], ['Aushubtiefe 1,25 - 2 m', 'über 1,25 bis 2,00 m'], ['über 1,75 m bis 3,50 m tief', 'über 1,75 bis 3,50 m'],
    ['Breite bis 1,20 m', ''], ['Tiefe siehe Plan. Breite bis 2,00 m', ''], ['Dicke bis 15 cm', ''], ['Tiefbau, Fläche bis 3 m2', '']])('Tiefenstufe „%s“', (t, soll) => expect(tiefenstufe(t)).toBe(soll));
  it('nutzt die Sammelgruppe für nichtssagende Kurztexte', () => {
    expect(ein('DN 200', '', 'lfm', ['Kanal', 'Steinzeugrohre verlegen'])).toMatchObject({ name: 'Steinzeugrohre verlegen: DN 200', bereich: 'Rohrleitungen', einheit: 'm', merkmale: { Werkstoff: 'Steinzeug', Nennweite: 'DN 200' } });
  });
  it('meldet Fehler in der Regeldatei verständlich', () => {
    expect(() => leseRegeln(yaml.replace('mindestwerte: 3 ', 'mindestwerte: drei '))).toThrow('mindestwerte');
    expect(() => leseRegeln('a: [1')).toThrow('Zeile');
    expect(regeln.status).toBe('fachlich zu prüfen');
  });
});

describe('Gruppierung', () => {
  const k = (id: number, name: string, einheit = 'm', lang = ''): Kandidat => ({ id, ...ein(name, lang, einheit) });
  const nie = () => false;
  it('schlägt gleiche Leistungen mit anderem Wortlaut vor', () =>
    expect(schlageVor([k(1, 'Rohr Steinzeug DN 250 verlegen'), k(2, 'Steinzeugrohr DN 250 liefern und verlegen', 'lfm'), k(3, 'Boden lösen, Tiefe bis 2,00 m', 'm3')], 0.6, nie).map((v) => v.ids)).toEqual([[1, 2]]));
  it.each([
    ['Einheit', k(1, 'Rohr Steinzeug DN 250 verlegen'), k(2, 'Rohr Steinzeug DN 250 verlegen', 'St')],
    ['Nennweite', k(1, 'Rohr Steinzeug DN 250 verlegen'), k(2, 'Rohr Steinzeug DN 300 verlegen')],
    ['fehlende Nennweite', k(1, 'Rohr Steinzeug DN 250 verlegen'), k(2, 'Rohr Steinzeug verlegen')],
    ['Tiefenstufe', k(1, 'Boden lösen, Tiefe bis 1,75 m', 'm3'), k(2, 'Boden lösen, Tiefe bis 3,50 m', 'm3')],
    ['fehlende Tiefenstufe', k(1, 'Boden lösen, Tiefe bis 1,75 m', 'm3'), k(2, 'Boden lösen', 'm3')],
    ['Werkstoff', k(1, 'Rohr Steinzeug DN 250 verlegen'), k(2, 'Rohr Stahlbeton DN 250 verlegen')],
    ['Dicke', k(1, 'Asphalt aufbrechen, Dicke bis 15 cm', 'm2'), k(2, 'Asphalt aufbrechen, Dicke bis 30 cm', 'm2')],
  ])('fasst nie zusammen: %s', (_, a, b) => {
    expect(schlageVor([a, b], 0.3, nie)).toEqual([]);
    expect(unterschiede(a, b).length).toBeGreaterThan(0);
  });
  it('beachtet Ablehnungen', () => expect(schlageVor([k(1, 'Bauzaun stellen'), k(2, 'Bauzaun stellen')], 0.6, () => true)).toEqual([]));
});

describe('Preisindex', () => {
  const csv = 'Reihe;Basisjahr;Jahr;Quartal;Wert\nOrtskanäle;2021;2022;1;110,0\nOrtskanäle;2021;2024;Q1;125,4\nOrtskanäle;2021;2025;November;132,0\n';
  const reihe = new Map(leseIndexCsv(csv).map((w) => [w.quartal, w.wert]));
  it('liest CSV mit deutscher Zahlenschreibweise', () => expect([...reihe]).toEqual([['2022-Q1', '110'], ['2024-Q1', '125.4'], ['2025-Q4', '132']]));
  it('rechnet den Faktor, 132,0 / 110,0 = 1,2', () => {
    expect(rechneFaktor(reihe, '2022-Q1', '2025-Q4')).toMatchObject({ faktor: new Dez('1.2'), ersatz: false });
    expect(rechneFaktor(reihe, '2022-Q1', '2026-Q4')).toMatchObject({ nach: '2025-Q4', ersatz: true });
    expect(rechneFaktor(reihe, '2023-Q1', '2025-Q4')).toBeNull();
    expect(rechneFaktor(reihe, null, '2025-Q4')).toBeNull();
    expect(quartalAus('2024-04')).toBe('2024-Q2');
  });
  it.each([['Jahr;Wert\n1;2', 'fehlen Spalten'], [csv + 'X;2021;2025;5;1', 'Zeile 5: Quartal'], [csv + 'X;2021;2025;1;abc', 'Zeile 5: Wert'], [csv + 'Ortskanäle;2021;2022;1;111', 'zwei verschiedene'], ['', 'leer']])('lehnt fehlerhafte CSV ganz ab', (t, m) => expect(() => leseIndexCsv(t)).toThrow(m));
});

describe('Preisauswertung, von Hand nachgerechnet', () => {
  const p = (projekt: string, lvId: number, preisart: Preis['preisart'], ep: string, preisstand = '2024-01', menge = '100', faktor?: string): Preis =>
    ({ positionId: 0, projekt, lvId, preisart, ep: new Dez(ep), preisstand, menge: new Dez(menge), hochrechnung: faktor ? { faktor: new Dez(faktor), von: '', nach: '', ersatz: false } : null });
  // Projekt A: Auftrag 100 (Angebote 90/140 zählen nicht). B: Angebote 80, 120, 130 → 120. C: Angebote 95, 105 → 100,00… → 100. D: nur Schätzung.
  const A = [p('A', 1, 'auftrag', '100', '2024-03'), p('A', 2, 'angebot', '90'), p('A', 3, 'angebot', '140')];
  const B = [p('B', 4, 'angebot', '80'), p('B', 5, 'angebot', '120'), p('B', 6, 'angebot', '130', '2025-06')];
  const C = [p('C', 7, 'angebot', '95.50'), p('C', 8, 'angebot', '115.51')];
  const D = [p('D', 9, 'schaetzung', '999')];
  const w = (x: Preis[], art: 'projekt' | 'alle' = 'projekt', z: string | null = null) => werteAus(x, regeln.auswertung, art, z ? new Dez(z) : null);
  it('nimmt einen Wert je Projekt: Median aus 100, 120 und 105,505 = 105,51', () => {
    const a = w([...A, ...B, ...C, ...D]);
    expect([a.anzahlPreise, a.anzahlWerte, a.min!.toFixed(2), a.median!.toFixed(2), a.max!.toFixed(2), a.juengster!.ep.toFixed()]).toEqual([6, 3, '80.00', '105.51', '130.00', '130']);
    expect(a.einzelwerte.map((x) => x.zaehlt)).toEqual([true, false, false, true, true, true, true, true, false]);
  });
  it('umgestellt auf alle Preise: 80, 90, 95,50, 100, 115,51, 120, 130, 140 → 107,755', () => expect(w([...A, ...B, ...C, ...D], 'alle').median!.toFixed(2)).toBe('107.76'));
  it('rechnet vor dem Median hoch: 100×1,2=120; 110×1,1=121; 130×1,0=130 → 121', () =>
    expect(w([p('A', 1, 'auftrag', '100', '2022-01', '1', '1.2'), p('B', 2, 'auftrag', '110', '2023-01', '1', '1.1'), p('C', 3, 'auftrag', '130', '2025-01', '1', '1')]).median!.toFixed(2)).toBe('121.00'));
  it('mehrere gleiche Positionen in einem LV zählen nur einmal: (10+20)/2=15 und 30 → 22,50', () => expect(w([p('A', 1, 'angebot', '10'), p('A', 1, 'angebot', '20'), p('A', 2, 'angebot', '30')]).median!.toFixed(2)).toBe('22.50'));
  it('warnt bei wenigen Werten, fehlendem Index, Ausreißern und abweichender Menge', () => {
    expect(w(A).warnungen.join()).toMatch(/nur 1 Wert .*Originalpreise/);
    expect(w([...A, ...B, ...C, p('E', 10, 'auftrag', '500')]).einzelwerte.filter((x) => x.ausreisser).map((x) => x.preis.projekt)).toEqual(['E']);
    expect(w(A, 'projekt', '501').warnungen.join()).toContain('viel größer');
    expect(w(A, 'projekt', '500').warnungen.join()).not.toContain('viel größer');
    expect(w(A, 'projekt', '19').warnungen.join()).toContain('viel kleiner');
  });
  it('ohne Preise bleibt alles leer', () => expect(w(D)).toMatchObject({ median: null, min: null, max: null, anzahlWerte: 0, juengster: null }));
});
