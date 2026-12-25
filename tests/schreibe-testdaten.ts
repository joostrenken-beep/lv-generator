// Schreibt erfundene Beispieldateien, z. B. für die Gegenprobe mit pyGAEB:
//   npm run testdaten -- <Zielordner>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BEISPIEL_LV, gaebXml, grossesLv } from '../src/beispiel/generator.ts';

const ziel = process.argv[2];
if (!ziel) throw new Error('Bitte einen Zielordner angeben.');
mkdirSync(ziel, { recursive: true });
for (const ph of ['83', '84', '86'] as const) {
  writeFileSync(join(ziel, `beispiel.x${ph}`), gaebXml(BEISPIEL_LV, ph));
  writeFileSync(join(ziel, `gross.x${ph}`), gaebXml(grossesLv(2000), ph));
}
