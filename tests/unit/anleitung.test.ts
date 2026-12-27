import { expect, it } from 'vitest';
import { schreibeAnleitung } from '../../src/kern/ausgabe/anleitungPdf.ts';
import { leseSeiten, oeffnePdf } from '../../src/pdf/lesen.ts';

it('Die Kurzanleitung hat höchstens zwei Seiten', async () => {
  const doc = await oeffnePdf(await schreibeAnleitung());
  expect(doc.numPages).toBeLessThanOrEqual(2);
  expect((await leseSeiten(doc)).map((s) => s.stuecke.map((x) => x.text).join(' ')).join(' ')).toContain('bleibt beim Ingenieur');
});
