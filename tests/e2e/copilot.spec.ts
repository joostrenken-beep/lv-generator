import { expect, type Page, test } from '@playwright/test';

const BILDER = process.env.BILDER;
const bild = async (page: Page, name: string) => { if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png`, fullPage: true }); };

test('Copilot-Brücke: Text ansehen, kopieren, Antwort vergleichen, einzeln übernehmen', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./#/neu');
  await page.getByRole('button', { name: 'Beispielmaßnahme anlegen' }).click();
  await page.getByRole('button', { name: 'LV erstellen' }).click();
  await expect(page.getByText('neu, Text prüfen').first()).toBeAttached();
  const lv = page.url();
  await page.goto(lv.replace(/lv$/, 'copilot'));
  await page.getByText('Positionen wählen').click();
  await page.locator('.auswahl input').nth(0).check();
  await page.locator('.auswahl input').nth(1).check();
  await page.getByRole('button', { name: 'Text erstellen' }).click();
  const text = page.getByLabel('Text für Copilot');
  await expect(text).toContainText('Antworte nur mit JSON');
  await bild(page, 'copilot-text');
  await page.getByRole('button', { name: 'Text kopieren' }).click();
  await expect(page.getByRole('button', { name: 'Kopiert' })).toBeVisible();
  const inhalt = (await text.textContent())!;
  // Kopiert wird genau der angezeigte Text.
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(inhalt);
  // Der Weg zu Copilot und zurück übersteht ein Neuladen.
  await page.reload();
  await expect(text).toHaveText(inhalt);

  const kennung = inhalt.match(/"kennung": "(\w+)"/)![1];
  await page.getByLabel('Antwort von Copilot').fill(JSON.stringify({ kennung, texte: [{ nr: 'P1', langtext: 'Erster KI-Vorschlag für die Baustelle.' }, { nr: 'P2', langtext: 'Zweiter Vorschlag.' }] }));
  await page.getByRole('button', { name: 'Antwort prüfen' }).click();
  const v = page.getByTestId('vorschlag');
  await expect(v).toHaveCount(2);
  await bild(page, 'copilot-vergleich');
  await v.nth(0).getByRole('button', { name: 'Übernehmen' }).click();
  await expect(v.nth(0).getByText('Übernommen')).toBeVisible();
  await v.nth(1).getByRole('button', { name: 'Verwerfen' }).click();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.goto(lv);
  await expect(page.getByText('KI-Text')).toHaveCount(1);
  await page.goto(lv.replace(/lv$/, 'copilot'));
  await page.getByLabel('Antwort von Copilot').fill('Das geht leider nicht.');
  await page.getByRole('button', { name: 'Antwort prüfen' }).click();
  await expect(page.getByText('In der Antwort steht kein JSON')).toBeVisible();
});

test('Prüfbericht: Hinweise abhaken, Norm freigeben, Produktnamen pflegen', async ({ page }) => {
  await page.goto('./#/mehr');
  await page.getByLabel('Ein Eintrag je Zeile').first().fill('Dichtomax');
  await page.getByRole('heading', { name: 'Normverweise' }).click();
  await page.goto('./#/neu');
  await page.getByRole('button', { name: 'Beispielmaßnahme anlegen' }).click();
  await page.getByRole('button', { name: 'LV erstellen' }).click();
  await expect(page.getByText('neu, Text prüfen').first()).toBeAttached();
  await page.goto(page.url().replace(/lv$/, 'ausgabe'));
  await page.getByLabel('Vorbemerkungen', { exact: true }).fill('Dichtomax nach DIN 99999 in der Lindenstraße.');
  await page.getByRole('heading', { name: 'Prüfbericht' }).click();
  await page.locator('summary', { hasText: 'Produkte und Normen' }).click();
  await expect(page.getByText('Der Produktname „Dichtomax“ steht im Text')).toBeVisible();
  await bild(page, 'pruefbericht');
  await page.getByRole('button', { name: 'Norm freigeben' }).click();
  await expect(page.getByText('DIN 99999“ ist noch nicht freigegeben')).toHaveCount(0);
  await page.getByLabel('Geprüft und in Ordnung').locator('visible=true').first().check();
  await expect(page.locator('summary', { hasText: 'Produkte und Normen' })).toContainText('bestätigt');
  await page.reload();
  await expect(page.locator('summary', { hasText: 'Produkte und Normen' })).toContainText('bestätigt');
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.goto('./#/mehr');
  await expect(page.getByText('DIN 99999')).toBeVisible();
});

test('Kurzanleitung in der App und als PDF', async ({ page }) => {
  await page.goto('./#/mehr');
  await page.getByRole('link', { name: 'Kurzanleitung' }).click();
  await expect(page.getByRole('heading', { name: 'Neues LV erstellen' })).toBeVisible();
  await page.getByRole('button', { name: 'Als PDF erstellen' }).click();
  const laden = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF speichern oder teilen' }).click();
  expect((await laden).suggestedFilename()).toBe('LV-Generator_Kurzanleitung.pdf');
});
