import { Dez, menge as zeige } from '../zahl.ts';
import { type Formel, mitWerten, namen, rechne, type Werte } from './formel.ts';
import { type Antworten, type Lage, mitVerfahren, passendeFragen, pruefe } from './fragen.ts';
import type { Leistung, Regelwerk } from './regelwerk.ts';
import { type Haltung, type OffenerPunkt, type Verfahren, verfahrenVon } from './stand.ts';

export interface Nachweis { ort: string; schritte: string[]; ergebnis: string }
export interface Bedarf {
  id: string; los: string; leistung: Leistung;
  /** geforderte Merkmale; Tiefenstufe nur zur Anzeige, gepasst wird über tiefen */
  merkmale: Record<string, string>; tiefen: { min: Dez; max: Dez } | null;
  menge: Dez | null; fehlt: string[]; nachweis: Nachweis[]; hinweise: string[];
}
export interface Berechnung { bedarf: Bedarf[]; offen: OffenerPunkt[] }

/** „laenge_gesamt“ → „Länge gesamt“ */
const NAMEN: Record<string, string> = {
  dn: 'Nennweite (mm)', tiefe_anfang: 'Tiefe am Anfang', tiefe_ende: 'Tiefe am Ende', tiefe_mittel: 'Mittlere Tiefe', rohr_aussen: 'Rohraußendurchmesser', aussen_faktor: 'Faktor Rohraußendurchmesser',
  leitungszone_hoehe: 'Höhe der Leitungszone', verbaut: 'Verbau nötig (1 = ja)', verbau_ab: 'Grenztiefe Verbau', laenge_gesamt: 'Gesamtlänge', oberbau: 'Dicke Oberbau', altkanal_dn: 'Nennweite Altkanal (mm)',
  sanierleistung: 'Sanierungsleistung je Tag', proben_je_haltung: 'Proben je Haltung', haltung_anschluesse: 'Anschlüsse der Haltung', stillgelegt: 'Davon stillgelegt', einragend: 'Einragende Anschlüsse', wurzel_laenge: 'Länge mit Wurzeln', ablagerung_laenge: 'Länge mit Ablagerungen',
  unzugaenglich: 'Nicht erreichbare Schächte', schacht_san_zahl: 'Sanierte Schächte', schacht_san_dn: 'Schachtdurchmesser (mm)', schacht_san_tiefe: 'Mittlere Schachttiefe',
};
export const schoen = (n: string): string => {
  if (NAMEN[n]) return NAMEN[n];
  const t = n.replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü').replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const lies = (s: string | undefined | null): Dez | null => (s ? new Dez(s) : null);
const zwei = (d: Dez) => d.toDecimalPlaces(2);

export function tiefenstufeVon(t: Dez, grenzen: Dez[]): string {
  const m = (d: Dez) => d.toFixed(2).replace('.', ',');
  const i = grenzen.findIndex((g) => t.lte(g));
  if (i === 0) return `bis ${m(grenzen[0]!)} m`;
  return i < 0 ? `über ${m(grenzen.at(-1)!)} m` : `über ${m(grenzen[i - 1]!)} bis ${m(grenzen[i]!)} m`;
}

interface Zeile { ort: string; werte: Werte; h: Haltung | null }
interface Umfang { haltungen: Haltung[]; fest: Werte; zeilen: Zeile[] }

/** Leitet aus Antworten, Haltungen und Regeln die nötigen Leistungen mit Mengen ab. Reine Rechnung, keine Preise. */
export function berechne(r: Regelwerk, antworten: Antworten, haltungen: Haltung[]): Berechnung {
  const offen: OffenerPunkt[] = [];
  const a: Antworten = mitVerfahren({}, haltungen);
  // Annahmen können weitere Fragen freischalten, daher wiederholen, bis nichts mehr dazukommt.
  const gemeldet = new Set<string>();
  for (let neu = true; neu;) {
    neu = false;
    for (const q of passendeFragen(r, { ...antworten, ...a })) {
      if (gemeldet.has(q.id)) continue;
      gemeldet.add(q.id); neu = true;
      const w = antworten[q.id];
      if (w !== undefined && w !== null && w !== '') a[q.id] = w;
      else if (q.annahme !== null) { a[q.id] = q.annahme; offen.push({ art: 'annahme', text: `${q.text} Angenommen: ${q.annahme.replace('.', ',')}${q.einheit && ` ${q.einheit}`}.` }); }
      else if (q.id !== 'bauzeit' && q.id !== 'schaechte_neu' && q.id !== 'ort') offen.push({ art: 'unbekannt', text: q.text });
    }
  }

  // Leistungen, deren Frage gar nicht gestellt wurde, sind nicht offen, sondern entfallen.
  const entfallen: Record<string, Lage> = {};
  for (const q of r.fragen) if (pruefe(q.wenn, a, entfallen) === 'nein') entfallen[q.id] = 'nein';

  const fest: Werte = Object.fromEntries(r.werte.map((w) => [w.name, w.wert]));
  for (const q of r.fragen) if (q.typ === 'zahl') fest[q.id] = lies(a[q.id] as string | undefined);
  fest.oberbau = a.belag === 'Unbefestigt' ? new Dez(0) : a.belag ? fest.oberbau_cm?.div(100) ?? null : null;
  fest.einbauanteil = a.boden === 'vollständig' ? new Dez(100) : a.boden === 'nicht' ? new Dez(0) : fest.einbauanteil ?? null;

  const kanaele = a.system === 'beide' && a.lose === 'ja' ? ['Schmutzwasser', 'Regenwasser'] : [''];
  const bauweisen = a.lose_sanierung === 'ja' ? ['Offene Bauweise', 'Sanierung'] : [''];
  for (const h of haltungen) {
    const ort = `Haltung ${h.von || '?'} bis ${h.bis || '?'}`;
    if (verfahrenVon(h) === 'Reparatur' && ![h.kurzliner, h.manschetten, h.roboter].some((x) => Number(x) > 0)) offen.push({ art: 'unbekannt', text: `${ort}: Als Verfahren ist Reparatur gewählt, aber keine Stückzahl angegeben.` });
    if (verfahrenVon(h) === 'Schlauchliner' && h.anschluesse && Number(h.stillgelegt) > Number(h.anschluesse)) offen.push({ art: 'hinweis', text: `${ort}: Es sind mehr stillgelegte Anschlüsse angegeben als vorhanden.` });
  }
  if (a.kombiniert === 'ja' && fest.bauzeit) offen.push({ art: 'hinweis', text: 'Die angegebene Bauzeit gilt für die ganze Maßnahme. Leistungen, die nur während der offenen Bauweise nötig sind, etwa Überfahrten, rechnen ebenfalls damit.' });
  if (kanaele.length > 1 && haltungen.some((h) => !h.kanal)) offen.push({ art: 'unbekannt', text: 'Bei mindestens einer Haltung fehlt die Kanalart. Sie ist keinem Los zugeordnet und fehlt in den Mengen.' });
  if (a.system === 'beide' && (a.verfahren as string[]).includes('Offene Bauweise')) offen.push({ art: 'hinweis', text: 'Jede Haltung rechnet mit eigenem Graben. Liegen Schmutz- und Regenwasserkanal in einem gemeinsamen Graben, sind Aushub, Verbau und Oberfläche zu hoch.' });
  if (a.wiederherstellung === 'ganze Fahrbahn' && a.anschluesse_neu === 'ja') offen.push({ art: 'hinweis', text: 'Aufbruch und Wiederherstellung über Anschlussgräben außerhalb der Fahrbahn sind nicht enthalten.' });

  const bedarf: Bedarf[] = [];
  const erledigt = new Set<string>();
  for (const k of kanaele) for (const b of bauweisen) {
    const eigene = haltungen.filter((h) => (!k || h.kanal === k) && (!b || (verfahrenVon(h) === 'Offene Bauweise') === (b === 'Offene Bauweise'))), losname = [k, b].filter(Boolean).join(', ');
    if (eigene.length) bedarf.push(...rechneLos(r, a, fest, eigene, losname && `Los ${losname}`, erledigt, offen, entfallen));
  }
  const eindeutig = new Map(offen.map((o) => [o.text, o]));
  return { bedarf, offen: [...eindeutig.values()] };
}

function rechneLos(r: Regelwerk, a: Antworten, festAlle: Werte, alle: Haltung[], los: string, erledigt: Set<string>, offen: OffenerPunkt[], entfallen: Record<string, Lage>): Bedarf[] {
  const summe = (x: (Dez | null)[]) => (x.some((y) => y === null) ? null : x.reduce<Dez>((s, y) => s.plus(y!), new Dez(0)));
  const laenge = (hs: Haltung[]) => summe(hs.map((h) => lies(h.laenge)));
  /** Wochen aus den Tagesleistungen beider Bauweisen, dazu der Rechenweg. */
  const schaetzeBauzeit = (hs: Haltung[]): { wochen: Dez; text: string } | null => {
    const teile = [{ name: 'offene Bauweise', hs: hs.filter((h) => verfahrenVon(h) === 'Offene Bauweise'), je: festAlle.tagesleistung }, { name: 'Sanierung', hs: hs.filter((h) => verfahrenVon(h) !== 'Offene Bauweise'), je: festAlle.sanierleistung }]
      .filter((t) => t.hs.length).map((t) => ({ ...t, m: laenge(t.hs) }));
    const woche = festAlle.arbeitstage, tage = summe(teile.map((t) => (t.m && t.je?.gt(0) ? t.m.div(t.je) : null)));
    if (!tage || !woche?.gt(0)) return null;
    const wochen = tage.div(woche).ceil(), rechnung = teile.map((t) => `${teile.length > 1 ? `${t.name} ` : ''}${zeige(t.m)} m ÷ ${zeige(t.je ?? null)} m je Tag`);
    return { wochen, text: `${rechnung.length > 1 ? `(${rechnung.join(' + ')})` : rechnung[0]} ÷ ${zeige(woche)} Tage je Woche, aufgerundet ${wochen} ${wochen.eq(1) ? 'Woche' : 'Wochen'}` };
  };

  const mitGroessen = (w: Werte): Werte => {
    // Auf Millimeter runden, damit sich jeder Schritt mit den angezeigten Zahlen nachrechnen lässt.
    for (const g of r.groessen) w[g.name] = rechne(g.formel, w)?.toDecimalPlaces(3) ?? null;
    return w;
  };
  const null0 = new Dez(0);
  /** Haltungen und Summen der Verfahren, für die eine Leistung gilt. */
  const umfaenge = new Map<string, Umfang>();
  const umfang = (fuer: Verfahren[]): Umfang => {
    const key = fuer.join(), da = umfaenge.get(key);
    if (da) return da;
    const haltungen = alle.filter((h) => fuer.includes(verfahrenVon(h)));
    const fest: Werte = { ...festAlle, laenge_gesamt: laenge(haltungen), anschluesse: summe(haltungen.map((h) => lies(h.anschluesse))), bauzeit: festAlle.bauzeit ?? schaetzeBauzeit(haltungen)?.wochen ?? null };
    const zeilen: Zeile[] = haltungen.map((h) => ({
      ort: `Haltung ${h.von || '?'} bis ${h.bis || '?'}${h.schaden && verfahrenVon(h) !== 'Offene Bauweise' ? ` (${h.schaden})` : ''}`, h,
      werte: mitGroessen({ ...fest, laenge: lies(h.laenge), dn: lies(h.dn), tiefe_anfang: lies(h.tiefeAnfang), tiefe_ende: lies(h.tiefeEnde), haltung_anschluesse: lies(h.anschluesse),
        // Hier heißt leer: keine. Fehlt bei einer Reparatur jede Stückzahl, steht das in den offenen Punkten.
        stillgelegt: lies(h.stillgelegt) ?? null0, kurzliner: lies(h.kurzliner) ?? null0, manschetten: lies(h.manschetten) ?? null0, roboter: lies(h.roboter) ?? null0 }),
    }));
    const u = { haltungen, fest, zeilen };
    umfaenge.set(key, u);
    return u;
  };
  if (!festAlle.bauzeit) {
    const z = schaetzeBauzeit(alle), teil = umfang(['Offene Bauweise']);
    if (z) offen.push({ art: 'annahme', text: `Bauzeit${los && ` ${los}`} aus der Kanallänge geschätzt: ${z.text}.${teil.haltungen.length && teil.haltungen.length < alle.length ? ` Davon offene Bauweise: ${teil.fest.bauzeit} ${teil.fest.bauzeit?.eq(1) ? 'Woche' : 'Wochen'}.` : ''}` });
  }
  const { fest: festOffen, zeilen: zeilenOffen } = umfang(['Offene Bauweise']);
  const anschluss: Zeile = { ort: 'Anschlussleitungen', h: null, werte: mitGroessen({ ...festOffen, ...Object.fromEntries(r.anschluss.map((g) => [g.name, rechne(g.formel, festOffen)])) }) };
  const mitAnschluss = a.anschluesse_neu === 'ja' && !festOffen.anschluesse?.isZero();

  // Grundwasser zählt nur, wenn es über der Grabensohle steht.
  const nass = zeilenOffen.map((z) => (z.werte.grabentiefe && festAlle.grundwasserstand ? z.werte.grabentiefe.gt(festAlle.grundwasserstand) : null));
  const wasser: Lage = a.grundwasser === undefined ? 'offen' : a.grundwasser === 'nein' ? 'nein' : nass.some((n) => n) ? 'ja' : nass.some((n) => n === null) ? 'offen' : 'nein';
  if (zeilenOffen.length && a.grundwasser === 'ja' && wasser === 'nein') offen.push({ art: 'hinweis', text: 'Das Grundwasser steht unter allen Grabensohlen. Es ist keine Wasserhaltung vorgesehen.' });

  const zahlname = (n: string) => r.fragen.find((q) => q.id === n)?.text ?? schoen(n);
  /** Benötigte, aber unbekannte Ausgangswerte einer Formel. */
  const fehlende = (f: Formel, w: Werte): string[] => namen(f).flatMap((n) => {
    if (w[n]) return [];
    const g = r.groessen.find((x) => x.name === n) ?? (w === anschluss.werte ? r.anschluss.find((x) => x.name === n) : undefined);
    if (g) { const u = fehlende(g.formel, w); if (u.length) return u; }
    if (n === 'oberbau') return ['Oberfläche und Oberbau'];
    if (n === 'einbauanteil') return ['Einbaufähiger Anteil des Aushubs'];
    if (n === 'anschluesse' || n === 'haltung_anschluesse') return ['Anzahl der Anschlüsse'];
    if (n === 'bauzeit' || n === 'laenge_gesamt') return ['Länge aller Haltungen'];
    return [zahlname(n)];
  });
  const schritte = (f: Formel, w: Werte, name: string, erg: Dez | null): string[] => {
    const aus: string[] = [], drin = new Set<string>();
    const geh = (x: Formel) => { for (const n of namen(x)) { const g = r.groessen.find((y) => y.name === n); if (g && !drin.has(n)) { drin.add(n); geh(g.formel); aus.push(zeile(n, g.formel, w[n] ?? null)); } } };
    const zeile = (n: string, x: Formel, e: Dez | null) => {
      const text = x.text.replace(/[a-z]\w*/g, (m) => (/^(max|min|aufrunden|pi)$/.test(m) ? m : schoen(m))).replaceAll('*', '×').replaceAll('/', '÷').replaceAll('-', '−');
      const zahlen = mitWerten(x, w);
      return `${schoen(n)} = ${zahlen === zeige(e) ? '' : `${text === zahlen ? '' : `${text} = `}${zahlen} = `}${zeige(e)}`;
    };
    geh(f);
    aus.push(zeile(name, f, erg));
    return aus;
  };

  const bedarf: Bedarf[] = [];
  for (const l of r.leistungen) {
    const { haltungen, fest, zeilen } = umfang(l.fuer);
    if (!haltungen.length || (l.einmal && erledigt.has(l.id))) continue;
    if (l.je === 'anschluss' && (a.anschluesse_neu === 'nein' || fest.anschluesse?.isZero())) continue;
    const lage = pruefe(l.wenn, a, { ...entfallen, grundwasser_im_graben: wasser });
    if (lage === 'nein') continue;
    if (lage === 'offen') { offen.push({ art: 'unbekannt', text: `Noch nicht entschieden, ob „${l.text}“ nötig ist. Dazu fehlt eine Antwort.` }); continue; }

    if (l.einmal) erledigt.add(l.id);
    const gruppen = new Map<string, Bedarf>();
    const nimm = (merkmale: Record<string, string>, tiefe: Dez | null): Bedarf => {
      const m = { ...merkmale };
      for (const [k, frage] of Object.entries(l.merkmale)) { const w = a[frage]; if (typeof w === 'string' && w) if (w !== 'keine Vorgabe') m[k] = k === 'Nennweite' ? `DN ${w}` : k === 'Wanddicke' ? `${w.replace('.', ',')} mm` : w; }
      const id = [los, l.id, ...Object.values(merkmale)].filter(Boolean).join('|');
      const b = gruppen.get(id) ?? { id, los, leistung: l, merkmale: m, tiefen: null, menge: new Dez(0), fehlt: [], nachweis: [], hinweise: [] };
      if (tiefe) b.tiefen = b.tiefen ? { min: Dez.min(b.tiefen.min, tiefe), max: Dez.max(b.tiefen.max, tiefe) } : { min: tiefe, max: tiefe };
      gruppen.set(id, b);
      return b;
    };
    const addiere = (b: Bedarf, ort: string, w: Werte, f: Formel = l.menge) => {
      const roh = rechne(f, w), e = roh && zwei(roh);
      if (e === null) { b.menge = null; for (const x of fehlende(f, w)) b.fehlt.push(`${ort}: ${x}`); } else if (b.menge) b.menge = b.menge.plus(e);
      b.nachweis.push({ ort, schritte: schritte(f, w, 'Menge', e), ergebnis: `${zeige(e)} ${l.einheit}` });
    };
    const teile = (w: Werte, h: Haltung | null): Record<string, string> => {
      const m: Record<string, string> = {};
      if (l.teile.includes('nennweite')) m.Nennweite = w.dn ? `DN ${w.dn}` : '';
      if (l.teile.includes('profil')) m.Profil = h?.profil && h.profil !== 'Kreisprofil' ? h.profil : '';
      if (l.teile.includes('werkstoff')) m.Werkstoff = h?.werkstoff ?? '';
      if (l.teile.includes('tiefenstufe')) m.Tiefenstufe = w.grabentiefe ? tiefenstufeVon(w.grabentiefe, r.tiefenstufen) : '';
      return m;
    };

    if (l.je === 'projekt') addiere(nimm({}, null), 'Maßnahme', fest);
    else if (l.je === 'schacht') schaechte(l, haltungen, fest, r, offen, nimm, addiere);
    else for (const z of [...(l.je === 'haltung' ? zeilen : []), ...(l.je === 'anschluss' || (l.mitAnschluss && mitAnschluss) ? [anschluss] : [])]) {
      if (l.nur) {
        const n = rechne(l.nur, z.werte);
        if (n === null) { const b = nimm(teile(z.werte, z.h), null); b.menge = null; for (const x of fehlende(l.nur, z.werte)) b.fehlt.push(`${z.ort}: ${x}`); continue; }
        if (n.isZero()) continue;
      }
      addiere(nimm(teile(z.werte, z.h), l.teile.includes('tiefenstufe') ? z.werte.grabentiefe ?? null : null), z.ort, z.werte);
    }
    if (l.mitAnschluss && a.anschluesse_neu === undefined) for (const b of gruppen.values()) b.hinweise.push('Anschlussleitungen sind nicht enthalten, weil noch unbekannt ist, ob sie erneuert werden.');
    for (const b of gruppen.values()) if (b.merkmale.Profil) b.hinweise.push(`${b.merkmale.Profil}: Die Nennweite ist die Breite. Bitte die Höhe im Text ergänzen.`);
    if (l.einmal && los) for (const b of gruppen.values()) b.hinweise.push('Gilt für die ganze Maßnahme und steht nur in diesem Los.');
    for (const b of gruppen.values()) { b.fehlt = [...new Set(b.fehlt)]; if (b.menge === null || b.menge.gt(0)) bedarf.push(b); }
  }
  return bedarf;
}

function schaechte(l: Leistung, haltungen: Haltung[], fest: Werte, r: Regelwerk, offen: OffenerPunkt[], nimm: (m: Record<string, string>, t: Dez | null) => Bedarf, addiere: (b: Bedarf, ort: string, w: Werte) => void): void {
  const tiefen = new Map<string, Dez | null>();
  for (const h of haltungen) for (const [name, t] of [[h.von, lies(h.tiefeAnfang)], [h.bis, lies(h.tiefeEnde)]] as const) {
    if (!name) { offen.push({ art: 'unbekannt', text: 'Bei mindestens einer Haltung fehlt der Name eines Schachtes. Er ist in der Schachtzahl nicht enthalten.' }); continue; }
    const alt = tiefen.get(name) ?? null;
    tiefen.set(name, alt && t ? Dez.max(alt, t) : alt ?? t);
  }
  const neu = fest.schaechte_neu;
  if (neu && !neu.eq(tiefen.size)) {
    // Welche Schächte neu sind, ist nicht bekannt. Deshalb ohne Tiefenstufe.
    const b = nimm({}, null);
    b.menge = neu;
    b.nachweis.push({ ort: 'Maßnahme', schritte: [`Neue Schächte laut Angabe = ${zeige(neu)}`], ergebnis: `${zeige(neu)} ${l.einheit}` });
    if (l.teile.includes('tiefenstufe')) b.hinweise.push(`Die Haltungsliste enthält ${tiefen.size} Schächte, neu gebaut werden laut Angabe ${zeige(neu)}. Welche das sind, ist unbekannt, daher keine Aufteilung nach Tiefe.`);
    return;
  }
  if (!neu) offen.push({ art: 'annahme', text: `Alle ${tiefen.size} Schächte der Haltungsliste werden neu gebaut.` });
  for (const [name, t] of tiefen) {
    const b = nimm(l.teile.includes('tiefenstufe') ? { Tiefenstufe: t ? tiefenstufeVon(t, r.tiefenstufen) : '' } : {}, l.teile.includes('tiefenstufe') ? t : null);
    if (!t && l.teile.includes('tiefenstufe')) b.hinweise.push(`Schacht ${name}: Tiefe unbekannt.`);
    addiere(b, `Schacht ${name}`, fest);
  }
}
