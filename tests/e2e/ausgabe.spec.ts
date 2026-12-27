import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const BILDER = process.env.BILDER;

async function bisAusgabe(page: Page) {
  await page.goto('#/import');
  await page.getByRole('button', { name: 'Drei Beispielprojekte laden' }).click();
  await expect(page).toHaveURL(/gruppen/);
  await page.goto('#/neu');
  await page.getByRole('button', { name: 'Beispielmaßnahme anlegen' }).click();
  await page.getByRole('button', { name: 'LV erstellen' }).click();
  await page.getByRole('link', { name: /Ausgeben als X83/ }).click();
  await expect(page.getByRole('heading', { name: 'Prüfung der Ausschreibung' })).toBeVisible();
}

test('Ausgabe: erst prüfen, dann X83, Word, PDF und Excel', async ({ page }) => {
  test.setTimeout(60_000);
  const fehler: string[] = [];
  page.on('pageerror', (e) => fehler.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') fehler.push(m.text()); });
  await bisAusgabe(page);
  const x83 = page.getByRole('button', { name: 'GAEB X83' });
  await expect(page.getByText('Neuer Text ist noch nicht geprüft (22 Stellen)')).toBeVisible();
  await expect(x83).toBeDisabled();

  await page.getByLabel('Vergabe- oder LV-Nummer').fill('V-2026-01');
  await page.getByLabel('Auftraggeber', { exact: true }).fill('Stadtwerke Musterstadt (erfunden)');
  await page.getByLabel('Straße und Hausnummer').fill('Beispielweg 1');
  await page.getByLabel('Postleitzahl').fill('00000');
  await page.getByLabel('Ort des Auftraggebers').fill('Musterstadt');
  await page.getByRole('textbox', { name: 'Vorbemerkungen', exact: true }).fill('Wie Angebot der Erfundene Tiefbau GmbH');
  await page.getByRole('textbox', { name: 'Vorbemerkungen', exact: true }).blur();
  await expect(page.getByText('Der Bietername „Erfundene Tiefbau GmbH“ steht im Text: Vorbemerkungen')).toBeVisible();
  await page.getByRole('textbox', { name: 'Vorbemerkungen', exact: true }).fill('');
  await page.getByRole('textbox', { name: 'Vorbemerkungen', exact: true }).blur();
  await page.getByLabel('Vorbemerkungen aus einem Quell-LV anfügen').selectOption({ index: 1 });
  await expect(page.getByRole('textbox', { name: 'Vorbemerkungen', exact: true })).toHaveValue(/Trennsystem/);
  await expect(page.getByText('Der Bietername')).toHaveCount(0);

  await page.getByText('22 Positionen hier klären').click();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e4-pruefung.png`, fullPage: true });
  for (let n = 22; n > 0; n--) {
    await expect(page.locator('.klaeren')).toHaveCount(n);
    await page.locator('.klaeren').first().getByRole('button', { name: 'Text ist geprüft' }).click();
  }
  await expect(x83).toBeEnabled();

  const speichere = async (knopf: string) => {
    await page.getByRole('button', { name: knopf, exact: true }).click();
    const [ab] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Speichern oder teilen' }).click({ timeout: 20_000 })]);
    return { name: ab.suggestedFilename(), inhalt: readFileSync(await ab.path()) };
  };
  const x = await speichere('GAEB X83');
  expect(x.name).toBe('LV_Beispiel_Kanalbau_erfunden.X83');
  expect(x.inhalt.toString()).toContain('<DP>83</DP>');
  expect(x.inhalt.toString()).not.toContain('<UP>');
  await expect(page.getByText('fehlerfrei zurückgelesen')).toBeVisible();
  await expect(page.getByText('noch nicht am offiziellen GAEB-Schema geprüft')).toBeVisible();
  if (BILDER) await page.screenshot({ path: `${BILDER}/e4-ausgabe.png`, fullPage: true });
  const w = await speichere('Word');
  expect([w.name, w.inhalt.subarray(0, 2).toString()]).toEqual(['LV_Beispiel_Kanalbau_erfunden.docx', 'PK']);
  const p = await speichere('PDF');
  expect([p.name, p.inhalt.subarray(0, 5).toString()]).toEqual(['LV_Beispiel_Kanalbau_erfunden.pdf', '%PDF-']);
  const e = await speichere('Excel erstellen');
  expect([e.name, e.inhalt.subarray(0, 2).toString()]).toEqual(['INTERN_LV_Beispiel_Kanalbau_erfunden.xlsx', 'PK']);

  // Mit den offiziellen Schemadateien (nicht im Repository, Ordner über GAEB_XSD) prüft die App die Datei selbst.
  const xsd = process.env.GAEB_XSD;
  if (xsd) {
    const zurueck = page.url();
    await page.goto('#/mehr');
    await page.getByLabel('Schemadateien laden').setInputFiles(readdirSync(xsd).map((n) => `${xsd}/${n}`));
    await expect(page.getByText('GAEB_DA_XML_83_3.3_2021-05.xsd')).toBeVisible();
    await page.goto(zurueck);
    await page.getByRole('button', { name: 'GAEB X83' }).click();
    await expect(page.getByText('Die Datei entspricht dem GAEB-Schema.')).toBeVisible();
  }

  // Die eigene Ausschreibung lässt sich wieder einlesen.
  await page.goto('#/import');
  await page.locator('input[type=file]').first().setInputFiles({ name: x.name, mimeType: 'application/xml', buffer: x.inhalt });
  await expect(page.getByLabel('Projektname')).toHaveValue('Beispiel Kanalbau (erfunden)');
  expect(fehler).toEqual([]);
});

test('Ausgabe passt auf schmale Geräte', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await bisAusgabe(page);
  for (const s of await page.locator('main details:not([open]) > summary').all()) await s.click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

/** Handy-Verhalten: Antippen von Knopf, Häkchen oder Link nimmt dem Textfeld nicht den Fokus. */
const fokusBleibt = (page: Page) => page.addInitScript(() => document.addEventListener('mousedown', (e) => { if (!(e.target as Element).closest('input:not([type=checkbox]), textarea, select')) e.preventDefault(); }, true));

test('Text ändern und bestätigen, ohne das Feld zu verlassen: beides bleibt erhalten', async ({ page }) => {
  await fokusBleibt(page);
  await bisAusgabe(page);
  await page.getByText('22 Positionen hier klären').click();
  const karte = page.locator('.klaeren').first();
  await expect(karte.getByLabel('Langtext')).toHaveValue(/Zustand der Gebäude/);
  await karte.getByLabel('Langtext').fill('Eigener Text eins');
  await karte.getByRole('button', { name: 'Text ist geprüft' }).click();
  await expect(page.locator('.klaeren')).toHaveCount(21);

  // Dieselbe Position im LV: Text steht da, Häkchen ist gesetzt und bleibt es nach einer weiteren Änderung.
  await page.getByRole('link', { name: 'Positionen im LV ändern' }).click();
  await page.locator('details.gliederung > summary').first().click();
  const p = page.locator('details.position').nth(1);
  await p.locator('> summary').click();
  await p.getByText('Texte', { exact: true }).click();
  await expect(p.getByLabel('Langtext')).toHaveValue('Eigener Text eins');
  const haken = p.getByLabel('Text geprüft');
  await expect(haken).toBeChecked();
  await haken.click();
  await expect(haken).not.toBeChecked();
  await p.getByLabel('Langtext').fill('Eigener Text zwei');
  await haken.click();
  await p.getByLabel('Kurztext').focus();
  await expect(haken).toBeChecked();
  await p.getByLabel('Kurztext').fill('Eigener Kurztext');
  await page.getByRole('link', { name: /Ausgeben als X83/ }).click();
  await expect(page.getByText('21 Positionen hier klären')).toBeVisible();
  await page.reload();
  await expect(page.getByText('21 Positionen hier klären')).toBeVisible();
});

test('jede Sperre einer Position lässt sich auf der Ausgabeseite klären', async ({ page }) => {
  await fokusBleibt(page);
  await bisAusgabe(page);
  await page.getByRole('link', { name: 'Positionen im LV ändern' }).click();
  await page.locator('details.gliederung > summary').first().click();
  await page.getByRole('button', { name: 'Position hinzufügen' }).first().click();
  await page.getByRole('button', { name: 'Leere Position' }).click();
  await page.getByRole('link', { name: /Ausgeben als X83/ }).click();
  await page.getByText('23 Positionen hier klären').click();
  const k = page.locator('.klaeren').filter({ hasText: 'Menge fehlt' });
  await expect(k).toContainText('Kurztext fehlt');
  await k.getByLabel('Einheit').fill('Stück');
  await k.getByLabel('Menge').fill('2,5');
  const neu = page.locator('.klaeren').filter({ hasText: 'mehr als vier Zeichen' });
  await neu.getByLabel('Kurztext').fill('Eigene Leistung');
  await neu.getByLabel('Einheit').fill('St');
  await neu.getByLabel('Einheit').press('Enter');
  await expect(page.getByText('mehr als vier Zeichen')).toHaveCount(0);
  await expect(page.getByText('Menge fehlt')).toHaveCount(0);
  for (let n = 23; n > 0; n--) {
    await expect(page.locator('.klaeren')).toHaveCount(n);
    await page.locator('.klaeren').first().getByRole('button', { name: 'Text ist geprüft' }).click();
  }
  await expect(page.getByText('Vor der Ausgabe zu klären')).toHaveCount(0);
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(page.getByText('LV_Beispiel_Kanalbau_erfunden.pdf')).toBeVisible();
});

test('Vorlage freigeben und eigene Fassung schreiben', async ({ page }) => {
  await fokusBleibt(page);
  await bisAusgabe(page);
  const url = page.url();
  await page.getByText('22 Positionen hier klären').click();
  await page.locator('.klaeren').first().getByRole('button', { name: 'Text und Vorlage sind geprüft' }).click();
  await expect(page.locator('.klaeren')).toHaveCount(21);

  await page.getByRole('link', { name: 'Vorlagen bearbeiten' }).click();
  await expect(page.getByText('64 von 65 Vorlagen fachlich zu prüfen')).toBeVisible();
  await page.getByText('Vorlagen ansehen und ändern').click();
  const v = page.locator('.vorlage').filter({ hasText: 'Optische Inspektion des Kanals' });
  await v.locator('summary').click();
  await v.getByRole('textbox').fill('Eigene Fassung für die Inspektion.');
  await v.getByLabel('Fachlich geprüft').click();
  await expect(page.getByText('63 von 65 Vorlagen')).toBeVisible();
  await expect(v.getByText('eigene Fassung', { exact: true })).toBeVisible();
  if (BILDER) await page.screenshot({ path: `${BILDER}/vorlagen.png` });
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.goto(url.replace('/ausgabe', '/lv'));
  await page.getByRole('button', { name: 'Neu berechnen' }).click();
  await page.getByRole('link', { name: /Ausgeben als X83/ }).click();
  await expect(page.getByText('20 Positionen hier klären')).toBeVisible();
});
