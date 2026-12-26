import { flach, type Gliederung, type LvDokument, type Meldung, type Position } from '../typen.ts';
import { menge as alsMenge } from '../zahl.ts';
import { ozSchluessel } from '../ordnung.ts';

export interface Verknuepfung {
  dokument: LvDokument;
  meldungen: Meldung[];
  treffer: number;
  gesamt: number;
}

/** Hat die Datei überwiegend keine Kurztexte, lohnt die Verknüpfung mit einer X83. */
export function brauchtTexte(dok: LvDokument): boolean {
  const alle = [...flach(dok.gliederung)];
  return alle.length > 0 && alle.filter((f) => !f.position.kurztext).length * 2 > alle.length;
}

/**
 * Ergänzt fehlende Angaben eines Angebots (X84) oder Auftrags (X86) über die OZ aus der X83.
 * Vorhandene Werte des Angebots bleiben immer stehen; Widersprüche werden gemeldet.
 */
export function verknuepfe(angebot: LvDokument, basis: LvDokument): Verknuepfung {
  const meldungen: Meldung[] = [];
  const quelle = new Map([...flach(basis.gliederung)].map((f) => [ozSchluessel(f.position.oz), f.position]));
  const titel = new Map<string, Gliederung>();
  const sammle = (g: Gliederung) => { titel.set(ozSchluessel(g.oz), g); g.untergliederung.forEach(sammle); };
  basis.gliederung.forEach(sammle);

  const gefunden = new Set<string>();
  let gesamt = 0;

  const ergaenzePosition = (p: Position): Position => {
    gesamt++;
    const s = ozSchluessel(p.oz);
    const b = quelle.get(s);
    if (!b) {
      meldungen.push({ schwere: 'warnung', code: 'link-ohne-x83', text: 'Die Position kommt in der X83 nicht vor.', oz: p.oz });
      return p;
    }
    gefunden.add(s);
    if (p.menge && b.menge && p.art !== 'zuschlag' && !p.menge.eq(b.menge))
      meldungen.push({ schwere: 'warnung', code: 'link-menge', text: `Die Menge weicht ab: ${alsMenge(p.menge)} im Angebot, ${alsMenge(b.menge)} in der X83.`, oz: p.oz });
    if (p.einheit && b.einheit && p.einheit !== b.einheit)
      meldungen.push({ schwere: 'warnung', code: 'link-einheit', text: `Die Einheit weicht ab: ${p.einheit} im Angebot, ${b.einheit} in der X83.`, oz: p.oz });

    // Die X84 kennt keine Positionsarten; maßgebend ist dann die X83.
    const artAusBasis = p.art === 'normal';
    const antwort = new Map(p.bieterangaben.map((a) => [a.kennung, a.antwort]));
    return {
      ...p,
      kurztext: p.kurztext || b.kurztext,
      // Die X84 enthält im Langtext nur Bieterangaben; der Vertragstext steht in der X83.
      langtext: p.kurztext ? p.langtext || b.langtext : b.langtext,
      menge: p.menge ?? b.menge,
      einheit: p.einheit || b.einheit,
      art: artAusBasis ? b.art : p.art,
      inSumme: artAusBasis ? p.inSumme && b.inSumme : p.inSumme,
      grundgruppe: artAusBasis ? b.grundgruppe : p.grundgruppe,
      pauschal: p.pauschal || b.pauschal,
      bieterangaben: b.bieterangaben.length
        ? b.bieterangaben.map((a) => ({ ...a, antwort: antwort.get(a.kennung) || a.antwort }))
        : p.bieterangaben,
    };
  };
  const ergaenze = (g: Gliederung): Gliederung => {
    const b = titel.get(ozSchluessel(g.oz));
    return {
      ...g,
      bezeichnung: g.bezeichnung || b?.bezeichnung || '',
      istLos: g.istLos || (b?.istLos ?? false),
      hinweise: g.hinweise.length ? g.hinweise : b?.hinweise ?? [],
      untergliederung: g.untergliederung.map(ergaenze),
      positionen: g.positionen.map(ergaenzePosition),
    };
  };

  const dokument: LvDokument = {
    ...angebot,
    projektname: angebot.projektname || basis.projektname,
    lvBezeichnung: angebot.lvBezeichnung || basis.lvBezeichnung,
    ort: angebot.ort || basis.ort,
    vorbemerkungen: angebot.vorbemerkungen.length ? angebot.vorbemerkungen : basis.vorbemerkungen,
    gliederung: angebot.gliederung.map(ergaenze),
  };
  for (const [s, b] of quelle)
    if (!gefunden.has(s)) meldungen.push({ schwere: 'warnung', code: 'link-fehlt', text: 'Die Position steht in der X83, aber nicht im Angebot.', oz: b.oz });
  return { dokument, meldungen, treffer: gefunden.size, gesamt };
}
