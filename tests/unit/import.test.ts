import { describe, expect, it } from 'vitest';
import { BEISPIEL_LV, type BPhase, gaebXml, grossesLv, summeCent } from '../../src/beispiel/generator.ts';
import { diagnosebericht } from '../../src/kern/gaeb/diagnose.ts';
import { importiereGaeb } from '../../src/kern/gaeb/importer.ts';
import { ozSchluessel } from '../../src/kern/ordnung.ts';
import { pruefeSummen, summiere } from '../../src/kern/gaeb/summen.ts';
import { brauchtTexte, verknuepfe } from '../../src/kern/gaeb/verknuepfung.ts';
import { flach, ImportFehler, type LvDokument } from '../../src/kern/typen.ts';

const b = (s: string) => new TextEncoder().encode(s);
const lese = (ph: BPhase, aendere = (s: string) => s) => importiereGaeb(`test.x${ph}`, b(aendere(gaebXml(BEISPIEL_LV, ph))));
const pos = (d: LvDokument, oz: string) => [...flach(d.gliederung)].find((f) => f.position.oz === oz)!.position;
const codes = (m: { code: string }[]) => m.map((x) => x.code);
const fehlerCode = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof ImportFehler ? e.code : String(e); } return 'kein Fehler'; };

describe('X83', () => {
  const d = lese('83');
  it('liest Kopfdaten, Vorbemerkungen und Hinweise', () => {
    expect(d).toMatchObject({ phase: '83', version: '3.3', projektname: 'Kanalerneuerung Beispielstraße', ort: 'Musterstadt', bieter: '', datum: '2024-03-15' });
    expect(d.vorbemerkungen).toHaveLength(2);
    expect(d.gliederung[0]!.untergliederung[0]!.hinweise).toEqual(['Die Zufahrt für Anlieger ist aufrechtzuerhalten.']);
  });
  it('liest Lose, Titel und alle 17 Positionen', () => {
    expect(d.gliederung.map((g) => [g.oz, g.istLos])).toEqual([['01', true], ['02', true]]);
    expect(d.gliederung[0]!.untergliederung.map((g) => g.oz)).toEqual(['01.01', '01.02', '01.03']);
    expect([...flach(d.gliederung)]).toHaveLength(17);
  });
  it('liest Texte, Mengen und Einheiten vollständig', () => {
    const p = pos(d, '01.02.0020');
    expect(p.kurztext).toBe('Boden Graben lösen, Tiefe bis 3,50 m');
    expect(p.langtext).toBe('Boden für Rohrgraben profilgerecht lösen, laden und fördern.\nTiefe über 1,75 bis 3,50 m.');
    expect(p.menge!.toFixed()).toBe('1048.375');
    expect(p.einheit).toBe('m3');
    expect(pos(d, '01.01.0010').langtext).toContain('Geräte & Unterkünfte');
  });
  it('erkennt alle Positionsarten', () => {
    const art = (oz: string) => { const p = pos(d, oz); return [p.art, p.inSumme]; };
    expect(art('01.02.0010')).toEqual(['normal', true]);
    expect(art('01.02.0030')).toEqual(['grund', true]);
    expect(art('01.02.0040')).toEqual(['alternativ', false]);
    expect(art('01.02.0050')).toEqual(['bedarf', false]);
    expect(art('01.02.0060')).toEqual(['bedarf', true]);
    expect(art('01.03.0040')).toEqual(['zuschlag', true]);
    expect(art('02.02.0010')).toEqual(['stundenlohn', true]);
    expect(pos(d, '01.01.0010').pauschal).toBe(true);
  });
  it('enthält keine Preise und keine Meldungen', () => {
    expect([...flach(d.gliederung)].every((f) => f.position.ep === null && f.position.gp === null)).toBe(true);
    expect(d.meldungen).toEqual([]);
  });
  it('hält Bieterfelder offen', () => {
    expect(pos(d, '01.03.0010').bieterangaben).toEqual([{ kennung: '1', vortext: 'Angebotenes Fabrikat:', nachtext: '', antwort: '' }]);
  });
});

describe('X86 und Summen', () => {
  const d = lese('86');
  it('liest Preise und Bieter, Summe stimmt auf den Cent', () => {
    expect(d.bieter).toBe('Erfundene Tiefbau GmbH');
    // Mit pyGAEB unabhängig nachgerechnet, siehe tests/gegenprobe_pygaeb.py
    expect(d.summe!.toFixed(2)).toBe('159871.80');
    expect(summiere(d.gliederung)).toMatchObject({ ohnePreis: 0 });
    expect(summiere(d.gliederung).gerechnet.toFixed(2)).toBe('159871.80');
    expect(pruefeSummen(d)).toEqual([]);
  });
  it('rundet kaufmännisch: 85,333 × 39,99 = 3.412,47', () => {
    expect(pos(d, '01.02.0060').gp!.toFixed(2)).toBe('3412.47');
  });
  it('meldet einen falschen Gesamtpreis samt Folgefehlern, ohne ihn zu ändern', () => {
    const f = lese('86', (s) => s.replace('<IT>3412.47</IT>', '<IT>3421.47</IT>'));
    const m = pruefeSummen(f);
    expect(codes(m)).toEqual(['gp-abweichung', 'summe-titel', 'summe-titel', 'summe-gesamt']);
    expect(m[0]!.oz).toBe('01.02.0060');
    expect(m[0]!.text).toContain('3.412,47 €');
    expect(m[3]!.text).toContain('Abweichung -9,00 €');
    expect(pos(f, '01.02.0060').gp!.toFixed(2)).toBe('3421.47');
  });
  it('stuft einen Cent Abweichung als Rundung ein', () => {
    expect(codes(pruefeSummen(lese('86', (s) => s.replace('<IT>3412.47</IT>', '<IT>3412.48</IT>'))))[0]).toBe('gp-rundung');
  });
  it('lässt fehlende Preise leer und meldet sie', () => {
    const f = lese('86', (s) => s.replace('<UP>39.99</UP><IT>3412.47</IT>', ''));
    expect(pos(f, '01.02.0060')).toMatchObject({ ep: null, gp: null });
    expect(codes(f.meldungen)).toEqual(['ep-fehlt']);
    expect(pruefeSummen(f).at(-1)!.text).toContain('1 Position(en) ohne Preis');
  });
  it('unterscheidet Preis 0,00 von fehlendem Preis', () => {
    const f = lese('86', (s) => s.replace('<UP>39.99</UP><IT>3412.47</IT>', '<UP>0.00</UP><IT>0.00</IT>'));
    expect(pos(f, '01.02.0060').ep!.toFixed(2)).toBe('0.00');
    expect(f.meldungen).toEqual([]);
  });
  it('meldet ungültige Zahlen, fremde Währung, doppelte OZ und unbekannte Elemente', () => {
    expect(codes(lese('86', (s) => s.replace('<UP>39.99</UP>', '<UP>39,99</UP>')).meldungen)).toEqual(['zahl-ungueltig', 'ep-fehlt']);
    expect(codes(lese('86', (s) => s.replace('<Cur>EUR', '<Cur>CHF')).meldungen)).toEqual(['waehrung']);
    expect(codes(lese('83', (s) => s.replace('RNoPart="0020"', 'RNoPart="0010"')).meldungen)).toEqual(['oz-doppelt']);
    expect(codes(lese('83', (s) => s.replace('<Qty>', '<Neuland>x</Neuland><Qty>')).meldungen)).toEqual(['element-unbekannt']);
  });
});

describe('X84 und Verknüpfung', () => {
  const x84 = lese('84'), x83 = lese('83');
  it('erkennt fehlende Texte und erklärt die scheinbare Summenabweichung', () => {
    expect(brauchtTexte(x84)).toBe(true);
    expect(brauchtTexte(x83)).toBe(false);
    const s = pruefeSummen(x84).filter((m) => m.code === 'summe-gesamt');
    expect(s[0]).toMatchObject({ schwere: 'warnung' });
    expect(s[0]!.text).toContain('192.463,60 €');
    expect(s[0]!.text).toContain('mit der X83 verknüpfen');
  });
  it('ergibt nach der Verknüpfung dasselbe LV wie die X86', () => {
    const v = verknuepfe(x84, x83);
    expect(v).toMatchObject({ treffer: 17, gesamt: 17, meldungen: [] });
    expect(pruefeSummen(v.dokument, true)).toEqual([]);
    const ohneZeile = (d: LvDokument) => JSON.stringify(d.gliederung, (k, w) => (k === 'zeile' ? undefined : w));
    expect(ohneZeile(v.dokument)).toBe(ohneZeile(lese('86')));
  });
  it('meldet Positionen ohne Gegenstück in beide Richtungen', () => {
    const v = verknuepfe(lese('84', (s) => s.replace('RNoPart="0060"', 'RNoPart="0061"')), x83);
    expect(v.meldungen.map((m) => [m.code, m.oz])).toEqual([['link-ohne-x83', '01.02.0061'], ['link-fehlt', '01.02.0060']]);
  });
  it('meldet abweichende Mengen und behält den Wert des Angebots', () => {
    const v = verknuepfe(lese('86', (s) => s.replace('<Qty>85.333</Qty>', '<Qty>90.000</Qty>')), x83);
    expect(codes(v.meldungen)).toEqual(['link-menge']);
    expect(pos(v.dokument, '01.02.0060').menge!.toFixed()).toBe('90');
  });
  it('vergleicht OZ ohne führende Nullen', () => expect(ozSchluessel('01. 02.0010')).toBe(ozSchluessel('1.2.10')));
});

describe('Ablehnung nicht unterstützter Dateien', () => {
  it.each([
    ['alt.d83', '00        83L                                  ', 'format-gaeb90'],
    ['alt.p83', '#begin[GAEB]\n', 'format-gaeb2000'],
    ['umbenannt.x83', '#begin[GAEB]\n', 'format-gaeb2000'],
    ['lv.pdf', '%PDF-1.7', 'format-pdf'],
    ['lv.zip', 'PK\u0003\u0004', 'format-zip'],
    ['leer.x83', '', 'datei-leer'],
    ['notiz.txt', 'Hallo', 'format-unbekannt'],
    ['kaputt.x83', '<GAEB><Award></GAEB>', 'xml-defekt'],
    ['fremd.xml', '<Rechnung/>', 'kein-gaeb'],
    ['boese.x83', '<!DOCTYPE GAEB [<!ENTITY a "x">]><GAEB>&a;</GAEB>', 'xml-dtd'],
  ])('%s → %s', (name, inhalt, code) => expect(fehlerCode(() => importiereGaeb(name, b(inhalt)))).toBe(code));
  it('lehnt andere Phasen und alte Versionen ab', () => {
    const x = gaebXml(BEISPIEL_LV, '83');
    expect(fehlerCode(() => importiereGaeb('r.x89', b(x.replaceAll('DA83', 'DA89').replace('<DP>83', '<DP>89'))))).toBe('phase-nicht-unterstuetzt');
    expect(fehlerCode(() => importiereGaeb('a.x83', b(x.replace('<Version>3.3', '<Version>2.0'))))).toBe('version-alt');
  });
});

describe('Kodierung und Größe', () => {
  it('liest Windows-Kodierung und UTF-16', () => {
    const x = gaebXml(BEISPIEL_LV, '83').replace('UTF-8', 'ISO-8859-1');
    expect(importiereGaeb('l.x83', Uint8Array.from(Buffer.from(x, 'latin1'))).projektname).toBe('Kanalerneuerung Beispielstraße');
    const u = Buffer.from('\uFEFF' + gaebXml(BEISPIEL_LV, '83').replace('UTF-8', 'UTF-16'), 'utf16le');
    expect(importiereGaeb('u.x83', Uint8Array.from(u)).projektname).toBe('Kanalerneuerung Beispielstraße');
  });
  it('liest 2.000 Positionen mit richtiger Summe', () => {
    const lv = grossesLv(2000);
    const d = importiereGaeb('g.x86', b(gaebXml(lv, '86')));
    expect(summiere(d.gliederung).gerechnet.times(100).toFixed(0)).toBe(summeCent(lv.titel).toString());
    expect(pruefeSummen(d)).toEqual([]);
  });
});

describe('Diagnosebericht', () => {
  it('nennt Aufbau und Codes, aber keinerlei Inhalte', () => {
    const roh = gaebXml(BEISPIEL_LV, '86').replace('<IT>3412.47</IT>', '<IT>9999.99</IT>');
    const d = importiereGaeb('Geheimprojekt Rathaus.x86', b(roh));
    const t = diagnosebericht('Geheimprojekt Rathaus.x86', b(roh), [...d.meldungen, ...pruefeSummen(d)]);
    expect(t).toContain('gp-abweichung: 1');
    expect(t).toContain('/GAEB/Award/BoQ/BoQBody/BoQCtgy@RNoPart');
    // Alle Textinhalte und Attributwerte der Quelle dürfen nicht vorkommen.
    const inhalte = [...roh.matchAll(/>([^<>]*[^<>\s][^<>]*)</g)].map((m) => m[1]!.trim()).filter((s) => s.length > 4);
    expect(inhalte.length).toBeGreaterThan(80);
    for (const s of [...inhalte, 'Geheimprojekt', 'Rathaus', '01.02']) expect(t).not.toContain(s);
  });
  it('funktioniert auch bei defekten Dateien', () => {
    expect(diagnosebericht('x.x83', b('<GAEB>'), [], new ImportFehler('xml-defekt', 'geheim', 1))).toMatch(/Abbruch: xml-defekt \(Zeile 1\)/);
  });
});
