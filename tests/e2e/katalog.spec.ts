import { expect, type Page, test } from '@playwright/test';
import { BEISPIEL_LV, type BLv, gaebXml } from '../../src/beispiel/generator.ts';

const rohr = (projekt: string, kurz: string, ep: number, datum: string): BLv => ({ ...BEISPIEL_LV, projekt, datum, titel: [{ nr: '01', name: 'Rohrleitungen', pos: [{ nr: '0010', kurz, einheit: 'm', menge: 100000, ep }] }] });
const lade = async (page: Page, lv: BLv) => {
  await page.goto('#/import');
  await page.locator('input[type=file]').first().setInputFiles({ name: `${lv.projekt}.x86`, mimeType: 'application/octet-stream', buffer: Buffer.from(gaebXml(lv, '86')) });
  await page.getByRole('button', { name: 'LV speichern' }).click();
  await expect(page).toHaveURL(/#\/lv\/\d+$/);
};

test('suchen, zusammenfassen, Index laden, Median ansehen, Merkmal korrigieren', async ({ page }) => {
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  await lade(page, rohr('Projekt A', 'Rohr Steinzeug DN 250 verlegen', 10000, '2022-02-15'));
  await lade(page, rohr('Projekt B', 'Steinzeugrohr DN 250 liefern und verlegen', 12000, '2024-01-15'));
  await lade(page, rohr('Projekt C', 'Rohr Steinzeug DN 250 verlegen', 13000, '2025-10-15'));
  await lade(page, rohr('Projekt D', 'Rohr Steinzeug DN 300 verlegen', 20000, '2025-10-15'));

  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByLabel('Suchbegriff').fill('steinzeug dn250');
  await expect(page.getByRole('status')).toHaveText('3 Positionen');
  await page.getByRole('link', { name: /1 Vorschlag zum Zusammenfassen/ }).click();
  await expect(page.locator('.auswahl')).toHaveCount(3);
  await expect(page.locator('.auswahl', { hasText: 'DN 300' })).toHaveCount(0);
  if (process.env.BILDER) await page.screenshot({ path: `${process.env.BILDER}/e2-gruppe.png`, fullPage: true });
  await page.getByRole('button', { name: 'Zusammenfassen' }).click();
  await expect(page.getByText('Keine offenen Vorschläge.')).toBeVisible();

  await page.getByRole('link', { name: 'Mehr', exact: true }).click();
  const csv = page.locator('section', { hasText: 'Preisauswertung und Preisindex' }).locator('input[type=file]');
  await csv.setInputFiles({ name: 'i.csv', mimeType: 'text/csv', buffer: Buffer.from('Reihe;Wert\nx;1') });
  await expect(page.getByText('fehlen Spalten')).toBeVisible();
  // Windows-Kodierung wie aus Excel
  await csv.setInputFiles({ name: 'i.csv', mimeType: 'text/csv', buffer: Buffer.from('Reihe;Basisjahr;Jahr;Quartal;Wert\r\nOrtskanäle;2021;2022;1;110,0\r\nOrtskanäle;2021;2024;1;120,0\r\nOrtskanäle;2021;2025;4;132,0\r\n', 'latin1') });
  await expect(page.getByText('3 Indexwerte übernommen.')).toBeVisible();
  await expect(page.getByLabel('Reihe für alle Leistungsbereiche')).toHaveValue('Ortskanäle (2021 = 100)');
  await page.getByLabel('Hochrechnen auf').selectOption('2025-Q4');
  if (process.env.BILDER) await page.locator('section', { hasText: 'Preisauswertung und Preisindex' }).screenshot({ path: `${process.env.BILDER}/e2-index.png` });

  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await expect(page.getByLabel('Suchbegriff')).toHaveValue('steinzeug dn250');
  if (process.env.BILDER) await page.screenshot({ path: `${process.env.BILDER}/e2-suche.png`, fullPage: true });
  await page.locator('.fund').first().click();
  await expect(page.locator('.grosspreis')).toContainText('130,00 €');
  await expect(page.getByText('Median aus 3 Projekten')).toBeVisible();
  await page.getByText('Rechenweg und Einzelpreise').click();
  await expect(page.getByText('100,00 € × 1,2000')).toBeVisible();
  await page.getByLabel('Ihre Menge zum Vergleich').fill('5.000');
  await expect(page.getByText('viel größer als in allen Quellen')).toBeVisible();
  if (process.env.BILDER) await page.screenshot({ path: `${process.env.BILDER}/e2-preis.png`, fullPage: true });

  await page.getByText('Leistungsbereich und Merkmale').click();
  await page.getByLabel('Werkstoff').fill('Beton');
  await page.getByRole('button', { name: 'Merkmale speichern' }).click();
  await page.reload();
  await page.getByText('Leistungsbereich und Merkmale').click();
  await expect(page.getByLabel('Werkstoff (von Hand)')).toHaveValue('Beton');
  expect(fehler).toEqual([]);
});

test('drei Beispielprojekte: Median ist der mittlere Preis', async ({ page }) => {
  await page.goto('#/import');
  await page.getByRole('button', { name: 'Drei Beispielprojekte laden' }).click();
  const v = page.locator('section.karte', { hasText: 'Boden Graben lösen' });
  await expect(v.locator('.auswahl')).toHaveCount(3);
  await v.getByRole('button', { name: 'Zusammenfassen' }).click();
  await expect(v).toHaveCount(0);
  await page.goto('#/suche');
  await page.getByLabel('Suchbegriff').fill('Boden Graben');
  await expect(page.getByRole('status')).toHaveText('3 Positionen');
  await page.locator('.fund').first().click();
  // 28,47 € × 0,86 = 24,48 € und × 1,13 = 32,17 €
  await expect(page.locator('.grosspreis')).toContainText('28,47 €');
  await expect(page.getByText('24,48 €').first()).toBeVisible();
  await expect(page.getByText('32,17 €').first()).toBeVisible();
});
