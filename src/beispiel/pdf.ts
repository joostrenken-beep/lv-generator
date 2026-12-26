import { type BLv, type BPos, type BTitel, summeCent } from './generator.ts';

/** Schreibt ein erfundenes LV als einfaches PDF (Helvetica, A4). Drei übliche Anordnungen der Mengenzeile. */
export type PdfLayout = 'unter' | 'zeile' | 'marken';
interface Opt { layout?: PdfLayout; ohnePreise?: boolean; nurBild?: boolean }

const de = (n: bigint, stellen: number) => {
  const s = n.toString().padStart(stellen + 1, '0');
  return s.slice(0, -stellen).replace(/\B(?=(\d{3})+$)/g, '.') + ',' + s.slice(-stellen);
};
const geld = (c: bigint) => de(c, 2);
// Laufweite von Helvetica für rechtsbündige Zahlen genau, für Text als Näherung.
const breite = (s: string, g: number) => [...s].reduce((b, c) => b + (/\d/.test(c) ? 556 : /[.,: ]/.test(c) ? 278 : c === '-' ? 333 : /[A-ZÄÖÜmw%]/.test(c) ? 720 : 500), 0) * g / 1000;
const SONDER: Record<string, number> = { '–': 0x96, '€': 0x80, '…': 0x85 };

export function beispielPdf(lv: BLv, { layout = 'unter', ohnePreise = false, nurBild = false }: Opt = {}): Uint8Array<ArrayBuffer> {
  const seiten: string[] = [];
  let s = '', y = 0, uebertrag = 0n;
  const L = 50, T = 125, R = 545, UNTEN = 760;
  const t = (x: number, yy: number, text: string, fett = false, g = 9) => {
    const roh = [...text].map((c) => String.fromCharCode(SONDER[c] ?? c.charCodeAt(0))).join('').replace(/[\\()]/g, '\\$&');
    s += `BT /F${fett ? 2 : 1} ${g} Tf ${x.toFixed(2)} ${(842 - yy).toFixed(2)} Td (${roh}) Tj ET\n`;
  };
  const r = (x: number, yy: number, text: string, fett = false) => t(x - breite(text, 9), yy, text, fett);
  const beginne = () => {
    s = '';
    t(L, 40, 'Stadtentwässerung Musterstadt (erfunden)'); r(R, 40, `Seite: ${seiten.length + 1}`);
    t(L, 54, `Projekt: ${lv.projekt}`);
    t(L, 68, `LV: ${lv.nummer}`);
    t(L, 90, 'OZ'); t(T, 90, 'Leistungsbeschreibung'); r(360, 90, 'Menge'); t(368, 90, 'ME'); r(455, 90, 'Einheitspreis'); r(R, 90, 'Gesamtbetrag');
    r(455, 101, 'in EUR'); r(R, 101, 'in EUR');
    y = 122;
    if (seiten.length && !ohnePreise) { t(T, y, 'Übertrag:'); r(R, y, geld(uebertrag)); y += 18; }
  };
  const schliesse = () => {
    if (!ohnePreise) { t(T, 785, 'Übertrag:'); r(R, 785, geld(uebertrag)); }
    t(L, 810, 'Druckdatum: 15.03.2024'); r(R, 810, 'Testdatengenerator');
    seiten.push(s);
  };
  const zeile = (h = 12) => { y += h; if (y > UNTEN) { schliesse(); beginne(); } };

  const position = (p: BPos, oz: string, bisher: bigint): bigint => {
    const zuschlag = p.art === 'zuschlag';
    const gp = zuschlag ? (bisher * BigInt(p.prozent!) * 2n + 100n) / 200n : (BigInt(p.menge ?? 1000) * BigInt(p.ep ?? 0) * 2n + 1000n) / 2000n;
    const nurEp = p.art === 'alternativ' || p.art === 'bedarf-ohne';
    const mengen = () => {
      if (zuschlag && ohnePreise) { t(T, y, 'Zuschlag ........ % auf ..............'); r(R, y, '..............'); return; }
      if (zuschlag) { t(T, y, `Zuschlag ${p.prozent},00 % auf ${geld(bisher)} EUR`); r(R, y, geld(gp)); return; }
      r(360, y, de(BigInt(p.menge ?? 1000), 3)); t(368, y, p.einheit ?? 'St');
      if (ohnePreise) { r(455, y, '..............'); r(R, y, nurEp ? 'nur Einh.-Pr.' : '..............'); return; }
      if (layout === 'marken') { zeile(); t(T, y, `EP: ${geld(BigInt(p.ep!))} EUR`); if (!nurEp) t(300, y, `GP: ${geld(gp)} EUR`); return; }
      r(455, y, geld(BigInt(p.ep!))); r(R, y, nurEp ? 'nur Einh.-Pr.' : geld(gp));
    };
    zeile(18);
    t(L, y, oz);
    t(T, y, p.kurz, layout !== 'zeile');
    if (layout === 'zeile' && !zuschlag) mengen();
    if (p.art) {
      const name = { grund: 'Grundposition', alternativ: 'Alternativposition', 'bedarf-ohne': 'Bedarfsposition ohne Gesamtbetrag', 'bedarf-mit': 'Bedarfsposition mit Gesamtbetrag', stundenlohn: '', zuschlag: '' }[p.art];
      if (name) { zeile(); t(T, y, name); }
    }
    for (const l of p.lang ?? []) { zeile(); t(T, y, l); }
    if (layout !== 'zeile' || zuschlag) { zeile(14); mengen(); }
    if (!nurEp) uebertrag += gp;
    return nurEp ? 0n : gp;
  };
  const titel = (g: BTitel, praefix: string) => {
    const oz = praefix + g.nr;
    zeile(24);
    if (y > UNTEN - 40) { schliesse(); beginne(); zeile(18); }
    t(L, y, oz, true); t(T, y, `${g.los ? 'Los ' : ''}${g.name}`, true);
    if (g.hinweis) { zeile(16); t(T, y, g.hinweis); }
    g.unter?.forEach((u) => titel(u, oz + '.'));
    let lokal = 0n;
    g.pos?.forEach((p) => { lokal += position(p, `${oz}.${p.nr}`, lokal); });
    zeile(18);
    t(T, y, `Summe ${oz} ${g.name}`, true); r(R, y, ohnePreise ? '..............' : geld(summeCent([g])), true);
  };

  if (nurBild) seiten.push('0.5 g 60 60 400 600 re f\n');
  else {
    beginne();
    lv.vorbemerkung.forEach((v) => { zeile(); t(T, y, v); });
    lv.titel.forEach((x) => titel(x, ''));
    zeile(30); t(L, y, 'Zusammenstellung', true);
    lv.titel.forEach((x) => { zeile(); t(L, y, x.nr); t(T, y, x.name); r(R, y, ohnePreise ? '..............' : geld(summeCent([x]))); });
    const netto = summeCent(lv.titel), steuer = (netto * 19n * 2n + 100n) / 200n;
    for (const [n, b] of [['Gesamtsumme netto', netto], ['zzgl. 19,00 % MwSt.', steuer], ['Gesamtsumme brutto', netto + steuer]] as const) { zeile(16); t(T, y, n, true); r(R, y, ohnePreise ? '..............' : geld(b), true); }
    schliesse();
  }

  const obj = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${seiten.length}/Kids[${seiten.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
    ...['Helvetica', 'Helvetica-Bold'].map((f) => `<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`),
    ...seiten.flatMap((x, i) => [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${x.length}>>stream\n${x}endstream`])];
  let aus = '%PDF-1.4\n';
  const lage = obj.map((o, i) => { const p = aus.length; aus += `${i + 1} 0 obj${o}endobj\n`; return p; });
  const xref = aus.length;
  aus += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${lage.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(aus, (c) => c.charCodeAt(0));
}
