import { namensformen } from '../kern/ausgabe/fundstellen.ts';
import { ANGABEN_LEER } from '../kern/ausgabe/modell.ts';
import { type Auftrag, baueAnfrage, type CopilotAnfrage, CopilotFehler, leseAntwort, type Material, MAX_TEXTE, type Vorschlag } from '../kern/copilot/bruecke.ts';
import { type Bekannt, Tarnung } from '../kern/copilot/tarnung.ts';
import { mitVerfahren, passendeFragen } from '../kern/lv/fragen.ts';
import { type LvPosition, type Stand, verfahrenVon } from '../kern/lv/stand.ts';
import { AusgabeDienst } from './ausgabe.ts';
import { Datenfehler } from './fehler.ts';
import type { ProjektDetail } from './projekt.ts';

/** Erweitert den Datendienst um die Copilot-Brücke. Er stellt Texte bereit und prüft Antworten, versendet aber nichts. */
export class CopilotDienst extends AusgabeDienst {
  private material(s: Stand): Material {
    const a = mitVerfahren(s.antworten, s.haltungen), de = (x: string) => x.replace('.', ',');
    // Freitextantworten wie der Ort bleiben draußen, sie enthalten fast immer Namen.
    const angaben = passendeFragen({ fragen: this.fragen() }, a).filter((f) => f.typ !== 'text').flatMap((f) => {
      const w = a[f.id];
      return w === undefined || w === null || w === '' || (Array.isArray(w) && !w.length) ? [] : [{ frage: f.text, antwort: `${Array.isArray(w) ? w.join(', ') : f.typ === 'zahl' ? de(w) : w}${f.einheit ? ` ${f.einheit}` : ''}` }];
    });
    // Ohne Schachtnamen und Längen
    const haltungen = [...new Set(s.haltungen.map((h) => `Kanal: ${[h.kanal, verfahrenVon(h), h.dn && `DN ${de(h.dn)}`, h.profil, h.werkstoff, h.tiefeAnfang && h.tiefeEnde && `Tiefe ${de(h.tiefeAnfang)} bis ${de(h.tiefeEnde)} m`].filter(Boolean).join(', ')}`))];
    const titel = s.lv?.titel ?? [];
    return {
      angaben, haltungen, titel: titel.map(({ id, name, los }) => ({ id, name, los })), vorbemerkungen: s.ausgabe?.vorbemerkungen ?? '',
      positionen: titel.flatMap((t) => t.positionen.map(({ id, kurztext, langtext, einheit }) => ({ id, kurztext, langtext, einheit }))),
    };
  }
  private bekannte(p: ProjektDetail): Bekannt[] {
    const f = this.fremdnamen(), a = p.stand.ausgabe, ort = p.stand.antworten.ort, e = this.pruefeinstellungen();
    const mit = (art: Bekannt['art'], w: (string | undefined)[]): Bekannt[] => w.flatMap((x) => (x?.trim() ? [{ art, wert: x }] : []));
    return [
      ...mit('BEGRIFF', e.begriffe), ...mit('BIETER', f.bieter.flatMap(namensformen)), ...mit('PROJEKT', [p.name, ...f.projekte]), ...mit('STRASSE', [p.name, ...f.projekte].flatMap((x) => x.match(/\p{Lu}[\p{L}-]*(?:weg|platz|ring|damm|ufer|stieg|siedlung|markt)(?!\p{L})/gu) ?? [])), ...mit('AUFTRAGGEBER', [a?.auftraggeber]), ...mit('STRASSE', [a?.strasse]),
      ...mit('ORT', [...(typeof ort === 'string' ? [ort, ...ort.split(/[,;/()]|\s(?:und|von|bis|in)\s/)] : []), a?.sitz, ...f.orte]), ...mit('NUMMER', [a?.nummer]),
      ...mit('BEGRIFF', this.produktnamen()),
    ];
  }

  /** Erstellt den Text zum Kopieren. Die Zuordnung der Platzhalter bleibt auf dem Gerät. */
  erstelleCopilotText(id: number, auftrag: Auftrag, positionen: string[] = []): CopilotAnfrage {
    const p = this.projekt(id), m = this.material(p.stand);
    if (!p.stand.lv) throw new Datenfehler('Es ist noch kein LV vorhanden.');
    if (auftrag === 'langtexte') {
      const w = new Set(positionen);
      m.positionen = m.positionen.filter((x) => w.has(x.id) && x.kurztext.trim());
      if (!m.positionen.length) throw new Datenfehler('Bitte wählen Sie mindestens eine Position mit Kurztext.');
      if (m.positionen.length > MAX_TEXTE) throw new Datenfehler(`Bitte wählen Sie höchstens ${MAX_TEXTE} Positionen auf einmal.`);
    }
    const kennung = crypto.randomUUID().slice(0, 8);
    const anfrage = baueAnfrage(auftrag, m, new Tarnung(this.bekannte(p), this.pruefregeln.keineStrassennamen), kennung);
    this.setze(`copilot:${id}`, JSON.stringify(anfrage));
    return anfrage;
  }
  /** Letzte Anfrage, damit ein Wechsel zu Copilot und zurück nichts verliert. */
  copilotText(id: number): CopilotAnfrage | null { return JSON.parse(this.lese(`copilot:${id}`) ?? 'null') as CopilotAnfrage | null; }

  /** Prüft die Antwort. Ändert nichts am LV. */
  pruefeCopilotAntwort(id: number, antwort: string): { vorschlaege: Vorschlag[]; abgelehnt: string[] } {
    const a = this.copilotText(id);
    if (!a) throw new Datenfehler('Bitte erstellen Sie zuerst einen Text für Copilot.');
    try { return leseAntwort(antwort, a, this.material(this.projekt(id).stand), this.pruefregeln.produktwoerter); } catch (e) { throw e instanceof CopilotFehler ? new Datenfehler(e.message) : e; }
  }

  /** Übernimmt genau einen vom Nutzer bestätigten Vorschlag. Der Text bleibt als KI-Text markiert und ist noch zu prüfen. */
  uebernimmVorschlag(id: number, v: Vorschlag): ProjektDetail {
    const s = this.projekt(id).stand, geaendert = 'Der Text wurde inzwischen geändert. Bitte prüfen Sie die Antwort noch einmal.';
    if (v.art === 'langtext') {
      if (!s.lv?.titel.some((t) => t.positionen.some((p) => p.id === v.position))) throw new Datenfehler('Die Position ist nicht mehr vorhanden.');
      return this.aenderePosition(id, v.position, (p) => {
        if (p.langtext !== v.vorher) throw new Datenfehler(geaendert);
        return { ...p, langtext: v.nachher, kiText: true, neu: true, textGeprueft: false, hand: [...new Set([...p.hand, 'text' as const])] };
      });
    }
    if (v.art === 'vorbemerkungen') {
      const a = { ...ANGABEN_LEER, ...s.ausgabe };
      if (a.vorbemerkungen !== v.vorher) throw new Datenfehler(geaendert);
      return this.speichereStand(id, { ausgabe: { ...a, vorbemerkungen: v.nachher, kiVorbemerkungen: true } });
    }
    if (!s.lv?.titel.some((t) => t.id === v.titel)) throw new Datenfehler('Der Titel ist nicht mehr vorhanden.');
    const neu: LvPosition = {
      id: `hand-${crypto.randomUUID()}`, leistung: null, kurztext: v.kurztext, langtext: v.langtext, menge: null, einheit: v.einheit, ep: null, neu: true, textGeprueft: false, kiText: true,
      hand: [], herkunft: null, alternativen: [], grund: `Vorschlag von Copilot, von Ihnen übernommen.${v.begruendung && ` Begründung: ${v.begruendung}`}`, preisgrund: 'Kein Preis vorhanden.', hinweise: ['Menge fehlt. Bitte von Hand eintragen.'],
    };
    return this.speichereStand(id, { lv: { ...s.lv, titel: s.lv.titel.map((t) => (t.id === v.titel ? { ...t, positionen: [...t.positionen, neu] } : t)) } });
  }
}
