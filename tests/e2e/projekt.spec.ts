import { expect, test } from '@playwright/test';
import { PLAN_50M } from '../../src/beispiel/plan.ts';

const BILDER = process.env.BILDER;

test('Beispielmaßnahme: LV erstellen, prüfen, ändern, rückgängig', async ({ page }) => {
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.goto('#/import');
  await page.getByRole('button', { name: 'Drei Beispielprojekte laden' }).click();
  await expect(page).toHaveURL(/gruppen/);
  await page.getByRole('link', { name: 'Erstellen', exact: true }).click();
  await page.getByRole('button', { name: 'Beispielmaßnahme anlegen' }).click();
  await expect(page.getByText('5 Haltungen, alle Maße vorhanden')).toBeVisible();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-uebersicht.png`, fullPage: true });
  await page.getByRole('button', { name: 'LV erstellen' }).click();
  await expect(page.getByText('22 Preise sind angenommen')).toBeVisible();
  await page.locator('.gliederung > summary', { hasText: 'Erdarbeiten' }).click();
  await page.getByText('22 Preislücken prüfen').click();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-luecken.png` });
  const l = page.locator('.luecke', { hasText: 'Dichtheitsprüfung' });
  await l.getByLabel('Angenommener Preis').fill('7,25');
  await l.getByLabel('Angenommener Preis').blur();
  await expect(l).toHaveCount(0);
  await page.locator('.luecke', { hasText: 'Optische Inspektion' }).getByRole('button', { name: 'Preis bestätigen' }).click();
  await expect(page.getByText('20 Preise sind angenommen')).toBeVisible();
  await page.getByText('20 Preislücken prüfen').click();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-lv.png`, fullPage: true });
  await page.locator('.position > summary', { hasText: 'Boden Graben lösen' }).click();
  await page.getByText('Rechenweg der Menge').click();
  await page.locator('.nachweis > summary', { hasText: 'S1 bis S2' }).click();
  await expect(page.getByText('= 40,00 × 1,20 × max(2,25 − 0,60; 0) = 79,20')).toBeVisible();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-position.png`, fullPage: true });
  const p = page.locator('.position', { hasText: 'Boden Graben lösen' });
  await p.getByLabel('Einheitspreis (€)').fill('10,00');
  await p.getByLabel('Einheitspreis (€)').blur();
  await expect(p.locator('summary').first()).toContainText('4.372,50 €');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(p.locator('summary').first()).not.toContainText('4.372,50 €');
  await p.getByLabel('Einheitspreis (€)').fill('10.5');
  await p.getByLabel('Einheitspreis (€)').blur();
  await expect(page.getByText('keine gültige Zahl')).toBeVisible();
  await page.reload();
  await expect(page.getByText('20 Preise sind angenommen')).toBeVisible();
  expect(fehler).toEqual([]);
});

test('Plan antippen, Fragen beantworten, LV ohne Quellen', async ({ page }) => {
  await page.goto('#/neu');
  await page.getByLabel('Name der Maßnahme').fill('Teststraße');
  await page.getByRole('button', { name: 'Maßnahme anlegen', exact: true }).click();
  await page.getByRole('link', { name: 'Plan hochladen' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('kein Bild') });
  await expect(page.getByText('weder ein PDF noch ein lesbares Bild')).toBeVisible();
  await page.getByRole('button', { name: 'Beispielplan verwenden' }).click();
  const plan = page.getByTestId('plan');
  await expect(plan).toBeVisible();
  // PDF-Koordinaten (Ursprung unten links, 842 × 595) in Klickpunkte umrechnen
  const tippe = async (x: number, y: number) => { const b = (await plan.boundingBox())!; await plan.click({ position: { x: (x / 842) * b.width, y: ((595 - y) / 595) * b.height } }); };
  await tippe(40, 60);
  await expect(page.getByText('zweiten Punkt')).toBeVisible();
  await tippe(40 + PLAN_50M, 60);
  await page.getByLabel('Abstand der beiden Punkte (m)').fill('50');
  await page.getByRole('button', { name: 'Maßstab übernehmen' }).click();
  await expect(page.getByText('Tippen Sie den ersten Schacht an.')).toBeVisible();
  await tippe(60, 275);
  await expect(page.getByText('mit S1 verbunden')).toBeVisible();
  await tippe(60 + PLAN_50M, 275);
  await expect(page.getByText('mit S2 verbunden')).toBeVisible();
  await tippe(510, 275);
  await expect(page.getByText('mit S3 verbunden')).toBeVisible();
  await page.getByRole('button', { name: 'Anschluss', exact: true }).click();
  await tippe(95, 330);
  await expect(page.getByText('1 Anschluss')).toBeVisible();
  await tippe(185, 215);
  await expect(page.getByText('2 Anschlüsse')).toBeVisible();
  await page.getByRole('button', { name: 'Größer' }).click();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-planzoom.png` });
  await page.getByRole('button', { name: 'Kleiner' }).click();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-plan.png`, fullPage: true });
  await page.getByRole('button', { name: 'Als Haltungen übernehmen' }).click();
  // Antippen ist auf etwa 1 m genau
  const text = await page.locator('.pdfpos summary', { hasText: 'S1 bis S2' }).innerText();
  const laenge = Number(text.match(/(\d+,\d+) m/)![1]!.replace(',', '.'));
  expect(Math.abs(laenge - 50)).toBeLessThan(1.5);
  expect(text).toContain('2 Anschlüsse');
  await expect(page.getByText('Angaben fehlen')).toHaveCount(2);
  await page.getByText('Angabe für alle Haltungen eintragen').click();
  await page.getByLabel('Nennweite für alle (mm)').fill('300');
  await page.getByLabel('Nennweite für alle (mm)').blur();
  await expect(page.getByText('DN 300')).toHaveCount(2);
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-haltungen.png`, fullPage: true });
  await page.locator('input[type=file]').setInputFiles({ name: 'h.csv', mimeType: 'text/csv', buffer: Buffer.from('Von;Bis;Länge\nS3;S4;12,5') });
  await expect(page.getByText('1 Haltung hinzugefügt.')).toBeVisible();
  await page.getByRole('link', { name: 'Fertig' }).click();
  await page.getByRole('link', { name: /Boden und Grundwasser/ }).click();
  await expect(page.getByLabel('teilweise')).toBeVisible();
  // Zwei schnelle Antworten hintereinander: Keine darf verloren gehen.
  await page.evaluate(() => { for (const n of ['boden', 'schadstoffe']) document.querySelectorAll<HTMLInputElement>(`input[name=${n}]`)[1]!.click(); });
  await expect(page.getByLabel('teilweise')).toBeChecked();
  await expect(page.getByRole('group', { name: 'Sind Schadstoffe' }).getByLabel('nein')).toBeChecked();
  await page.getByRole('textbox', { name: 'Welcher Anteil ist einbaufähig?' }).fill('120');
  await page.getByRole('textbox', { name: 'Welcher Anteil ist einbaufähig?' }).blur();
  await expect(page.getByText('Mehr als 100 %')).toBeVisible();
  await page.getByRole('group', { name: 'Steht Grundwasser im Graben an?' }).getByLabel('noch unbekannt').check();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e3-fragen.png`, fullPage: true });
  await page.getByRole('link', { name: 'Teststraße' }).click();
  await page.getByRole('button', { name: 'LV erstellen' }).click();
  await expect(page.getByText(/offene Punkte/)).toBeVisible();
  await page.locator('.gliederung > summary', { hasText: 'Erdarbeiten' }).click();
  await expect(page.locator('.gliederung[open] .position').first()).toContainText('Menge fehlt');
  await expect(page.locator('.gliederung[open] .position').first()).toContainText('neu, Text prüfen');
});

test('kein seitliches Verschieben auf schmalen Geräten', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('#/neu');
  await page.getByRole('button', { name: 'Beispielmaßnahme anlegen' }).click();
  await expect(page).toHaveURL(/projekt\/\d+$/);
  await page.getByRole('button', { name: 'LV erstellen' }).click();
  await expect(page).toHaveURL(/\/lv$/);
  const basis = page.url().replace(/.*#/, '#').replace('/lv', '');
  for (const teil of ['', '/lv', '/fragen/0', '/fragen/3', '/haltungen', '/plan']) {
    await page.goto(basis + teil);
    await expect(page.locator('h2').first()).toBeVisible();
    for (const s of await page.locator('main details:not([open]) > summary').all()) if (await s.isVisible()) await s.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), teil).toBeLessThanOrEqual(320);
  }
});
