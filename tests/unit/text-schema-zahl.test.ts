import { describe, expect, it } from 'vitest';
import { pruefeGegenSchema, waehleSchema } from '../../src/kern/gaeb/schema.ts';
import { leseText } from '../../src/kern/gaeb/text.ts';
import { leseXml } from '../../src/kern/gaeb/xmlbaum.ts';
import { Dez, euro, leseGaebZahl, menge, rundeGeld } from '../../src/kern/zahl.ts';

const b = (s: string) => new TextEncoder().encode(s);
const t = (s: string) => leseText(leseXml(b(`<DetailTxt>${s}</DetailTxt>`)));

describe('Texte', () => {
  it('behält Absätze und Umbrüche, trennt aber keine Wörter an Formatgrenzen', () => {
    expect(t('<Text><p><span>Ver</span><span>dichten </span><br/><span>lagenweise</span></p>\n  <p>Ende</p></Text>').text).toBe('Verdichten\nlagenweise\nEnde');
  });
  it('setzt Textfelder in den laufenden Satz', () => {
    const f = (kind: string) => `<Text><p>Stoff</p></Text><TextComplement Kind="${kind}" MarkLbl="b"><ComplBody>Beton C25/30</ComplBody></TextComplement>`;
    expect(t(f('Owner') + '<Text><p>oder gleichwertiger Art.</p></Text>').text).toBe('Stoff Beton C25/30 oder gleichwertiger Art.');
    expect(t(f('Owner') + '<Text><p>Neuer Absatz</p></Text>').text).toBe('Stoff Beton C25/30\nNeuer Absatz');
    expect(t(f('Bidder'))).toMatchObject({ text: 'Stoff [Bieterangabe b]', bieterangaben: [{ kennung: 'b', antwort: 'Beton C25/30' }] });
  });
  it('zählt Bilder, statt deren Daten als Text zu übernehmen', () => {
    expect(t('<Text><p>Skizze<image Type="image/png">AAAABBBB</image></p></Text>')).toMatchObject({ text: 'Skizze', bilder: 1 });
  });
});

describe('Zahlen', () => {
  it('formatiert deutsch', () => {
    expect(euro(new Dez('1234.56'))).toBe('1.234,56 €');
    expect(euro(new Dez('-1234567.5'))).toBe('-1.234.567,50 €');
    expect(euro(new Dez('0.125'))).toBe('0,125 €');
    expect(euro(null)).toBe('–');
    expect(menge(new Dez('1048.375'))).toBe('1.048,375');
  });
  it('rundet kaufmännisch und liest nur gültige Zahlen', () => {
    expect(rundeGeld(new Dez('2.675')).toFixed(2)).toBe('2.68');
    expect(leseGaebZahl(' 12.50 ')!.toFixed()).toBe('12.5');
    for (const s of ['', '1,5', '1e5', 'NaN', '0x10', 'abc']) expect(leseGaebZahl(s)).toBeNull();
  });
});

describe('Schemaprüfung mit erfundenem Schema (zwei Dateien, xs:include)', () => {
  const lib = b('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:simpleType name="tgPhase"><xs:restriction base="xs:string"><xs:enumeration value="83"/></xs:restriction></xs:simpleType></xs:schema>');
  const haupt = b('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns="urn:t" targetNamespace="urn:t" elementFormDefault="qualified"><xs:include schemaLocation="GAEB_DA_XML_Lib_3.3_2021-05.xsd"/><xs:element name="GAEB"><xs:complexType><xs:sequence><xs:element name="DP" type="tgPhase"/></xs:sequence></xs:complexType></xs:element></xs:schema>');
  const dateien = [{ name: 'GAEB_DA_XML_Lib_3.3_2021-05.xsd', inhalt: lib }, { name: 'GAEB_DA_XML_83_3.3_2021-05.xsd', inhalt: haupt }];
  const xml = (dp: string) => b(`<GAEB xmlns="urn:t">\n<DP>${dp}</DP></GAEB>`);
  it('findet gültige und ungültige Dateien', () => {
    expect(pruefeGegenSchema(xml('83'), '83', '3.3', dateien)).toMatchObject({ status: 'gueltig' });
    const e = pruefeGegenSchema(xml('84'), '83', '3.3', dateien);
    expect(e.status).toBe('ungueltig');
    expect(e.fehler[0]!.zeile).toBe(2);
  });
  it('meldet fehlende Schemata und fehlende Hilfsdatei', () => {
    expect(pruefeGegenSchema(xml('83'), '84', '3.3', dateien).status).toBe('kein-schema');
    expect(pruefeGegenSchema(xml('83'), '83', '3.3', [dateien[1]!]).status).toBe('schema-defekt');
    expect(waehleSchema(dateien, '83', '3.2')).toBeUndefined();
  });
});
