/** Erfundener Lageplan als PDF (A4 quer). Maßstab 1:500, also 50 m = 283,46 Punkte. */
export const PLAN_50M = 283.46;
export function beispielPlan(): Uint8Array<ArrayBuffer> {
  const t: string[] = [];
  const linie = (x1: number, y1: number, x2: number, y2: number, b = 1) => t.push(`${b} w ${x1} ${y1} m ${x2} ${y2} l S`);
  const text = (x: number, y: number, s: string, g = 11) => t.push(`BT /F1 ${g} Tf ${x} ${y} Td (${s}) Tj ET`);
  // Straße mit Knick
  t.push('0.9 g 40 250 m 520 250 l 790 390 l 790 440 l 505 300 l 40 300 l f 0.45 G 0 g');
  linie(40, 250, 520, 250); linie(520, 250, 790, 390); linie(40, 300, 505, 300); linie(505, 300, 790, 440);
  // Häuser
  for (let i = 0; i < 5; i++) { t.push(`0.75 g ${70 + i * 90} 330 50 40 re B ${70 + i * 90} 175 50 40 re B 0 g`); text(88 + i * 90, 345, String(i * 2 + 1)); text(88 + i * 90, 190, String(i * 2 + 2)); }
  text(220, 270, 'Beispielstra\\337e', 14);
  text(40, 550, 'Lageplan Beispielstra\\337e \\(erfunden\\), Ma\\337stab 1:500', 16);
  // Maßstabsleiste
  t.push('0 G'); linie(40, 60, 40 + PLAN_50M, 60, 2); linie(40, 54, 40, 66, 2); linie(40 + PLAN_50M, 54, 40 + PLAN_50M, 66, 2);
  text(36, 72, '0'); text(28 + PLAN_50M, 72, '50 m');
  const inhalt = t.join('\n');
  const objekte = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let aus = '%PDF-1.4\n';
  const orte = objekte.map((o, i) => { const ort = aus.length; aus += `${i + 1} 0 obj\n${o}\nendobj\n`; return ort; });
  const xref = aus.length;
  aus += `xref\n0 6\n0000000000 65535 f \n${orte.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(aus, (c) => c.charCodeAt(0));
}
