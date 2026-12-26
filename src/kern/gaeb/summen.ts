import { flach, type Gliederung, type LvDokument, type Meldung, type Position } from '../typen.ts';
import { Dez, euro, rundeGeld } from '../zahl.ts';

/** Rechnerischer Gesamtpreis oder null, wenn Menge oder Einheitspreis fehlen. */
export function rechneGp(p: Position): Dez | null {
  const menge = p.menge ?? (p.pauschal ? new Dez(1) : null);
  if (menge === null || p.ep === null) return null;
  const faktor = p.art === 'zuschlag' ? new Dez('0.01') : new Dez(1).minus((p.nachlassProzent ?? new Dez(0)).div(100));
  return rundeGeld(menge.times(p.ep).times(faktor));
}

export interface Summe {
  /** Aus den Positionen gerechnet (angegebener GP, ersatzweise Menge × EP). */
  gerechnet: Dez;
  /** Positionen, die zur Summe gehören, aber keinen Preis haben. */
  ohnePreis: number;
}

export function summiere(gl: Gliederung[]): Summe {
  let gerechnet = new Dez(0), ohnePreis = 0;
  for (const g of gl) {
    for (const p of g.positionen) {
      if (!p.inSumme) continue;
      const gp = p.gp ?? rechneGp(p);
      if (gp === null) ohnePreis++;
      else gerechnet = gerechnet.plus(gp);
    }
    const u = summiere(g.untergliederung);
    gerechnet = gerechnet.plus(u.gerechnet);
    ohnePreis += u.ohnePreis;
  }
  return { gerechnet, ohnePreis };
}

export const hatPreise = (dok: LvDokument): boolean =>
  [...flach(dok.gliederung)].some(({ position: p }) => p.ep !== null || p.gp !== null);

/** Prüft Menge × EP = GP, Titelsummen und Gesamtsumme. Ändert nichts am Dokument. */
export function pruefeSummen(dok: LvDokument, verknuepft = false): Meldung[] {
  if (dok.phase === '83') return [];
  // PDF einer Ausschreibung ohne Preise: nichts zu prüfen.
  if (dok.phase === 'pdf' && !hatPreise(dok)) return [];
  // Eine X84 enthält keine Positionsarten. Ohne X83 zählen Alternativ- und Bedarfspositionen
  // scheinbar mit; eine Abweichung ist dann kein belegter Fehler.
  const artenUnbekannt = dok.phase === '84' && !verknuepft;
  const m: Meldung[] = [];

  const vergleiche = (angegeben: Dez | null, gl: Gliederung[], wo: string, code: string, oz?: string) => {
    if (angegeben === null) return;
    const { gerechnet, ohnePreis } = summiere(gl);
    if (gerechnet.eq(angegeben)) return;
    m.push({
      schwere: artenUnbekannt ? 'warnung' : 'fehler', code, ...(oz && { oz }),
      text: `${wo}: angegeben ${euro(angegeben)}, gerechnet ${euro(gerechnet)}, Abweichung ${euro(angegeben.minus(gerechnet))}.` +
        (ohnePreis ? ` ${ohnePreis} Position(en) ohne Preis sind nicht enthalten.` : '') +
        (artenUnbekannt && code === 'summe-gesamt' ? ' Mögliche Ursache: Alternativ- und Bedarfspositionen sind in einer X84 nicht erkennbar. Bitte mit der X83 verknüpfen.' : ''),
    });
  };

  const geh = (g: Gliederung): void => {
    for (const p of g.positionen) {
      const soll = rechneGp(p);
      const basis = { oz: p.oz, ...(p.zeile && { zeile: p.zeile }) };
      if (p.gp === null) {
        // Im PDF steht bei „nur Einheitspreis“ üblicherweise kein Gesamtpreis.
        if (soll !== null && (p.inSumme || dok.phase !== 'pdf')) m.push({ ...basis, schwere: 'hinweis', code: 'gp-fehlt', text: `Der Gesamtpreis fehlt in der Datei. Für die Summenprüfung wird mit ${euro(soll)} gerechnet.` });
        continue;
      }
      // Nur mit EP prüfbar; fehlende EP meldet bereits der Import.
      if (soll === null) {
        if (p.ep !== null) m.push({ ...basis, schwere: 'hinweis', code: 'gp-nicht-pruefbar', text: 'Der Gesamtpreis ist nicht prüfbar, weil die Menge fehlt.' });
        continue;
      }
      if (!soll.eq(p.gp)) {
        const diff = p.gp.minus(soll);
        const rundung = diff.abs().lte('0.01');
        m.push({
          ...basis, schwere: rundung ? 'hinweis' : 'fehler', code: rundung ? 'gp-rundung' : 'gp-abweichung',
          text: `Menge × Einheitspreis ergibt ${euro(soll)}, angegeben sind ${euro(p.gp)} (Abweichung ${euro(diff)}).`,
        });
      }
    }
    g.untergliederung.forEach(geh);
    vergleiche(g.summe, [g], `Summe ${g.oz} ${g.bezeichnung}`.trim(), 'summe-titel', g.oz);
  };
  dok.gliederung.forEach(geh);
  vergleiche(dok.summe, dok.gliederung, 'Gesamtsumme', 'summe-gesamt');
  return m;
}
