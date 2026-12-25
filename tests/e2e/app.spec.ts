import { expect, type Page, test as basis } from '@playwright/test';
import { BEISPIEL_LV, gaebXml, grossesLv } from '../../src/beispiel/generator.ts';

/** Jeder Test schlägt fehl, sobald die App eine fremde Adresse anspricht oder ein Skriptfehler auftritt. */
const test = basis.extend<{ waechter: void }>({
  waechter: [async ({ context, page }, benutze) => {
    const fremd: string[] = [], fehler: string[] = [];
    context.on('request', (r) => { if (!/^(http:\/\/localhost:4173\/|blob:|data:)/.test(r.url())) fremd.push(r.url()); });
    page.on('pageerror', (e) => fehler.push(e.message));
    await benutze();
    expect(fremd).toEqual([]);
    expect(fehler).toEqual([]);
  }, { auto: true }],
});

const datei = (name: string, inhalt: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(inhalt) });
const waehle = (page: Page, name: string, inhalt: string) => page.locator('input[type=file]').first().setInputFiles(datei(name, inhalt));
const speichere = async (page: Page) => {
  await page.getByRole('button', { name: 'LV speichern' }).click();
  await expect(page).toHaveURL(/#\/lv\/\d+$/);
};
const beispiel = async (page: Page, ph: '83' | '84' | '86') => {
  await page.goto('#/lvs');
  await page.getByRole('link', { name: 'Einlesen' }).click();
  await page.getByRole('button', { name: `Beispiel X${ph}` }).click();
};

test('X83 einlesen, X84 verknüpfen, Werte ansehen, nach Neustart noch da', async ({ page }) => {
  await beispiel(page, '83');
  await expect(page.getByText('17 Positionen').last()).toBeVisible();
  await expect(page.getByText('Keine Auffälligkeiten gefunden.')).toBeVisible();
  await speichere(page);

  await beispiel(page, '84');
  await expect(page.getByText('mit der X83 verknüpfen').first()).toBeVisible();
  await expect(page.getByText('192.463,60 €').first()).toBeVisible();
  await page.getByLabel('Zugehörige X83').selectOption({ label: 'Kanalerneuerung Beispielstraße (17 von 17 OZ passen)' });
  await expect(page.getByText('Keine Auffälligkeiten gefunden.')).toBeVisible();
  await expect(page.getByLabel('Projektname')).toHaveValue('Kanalerneuerung Beispielstraße');
  await speichere(page);

  await expect(page.getByText('159.871,80 €')).toHaveCount(2);
  await page.getByText('Erdarbeiten').click();
  const p = page.locator('.position', { hasText: 'Boden Graben lösen' });
  await expect(p).toContainText('1.048,375 m3');
  await expect(p).toContainText('29.847,24 €');
  await p.locator('summary').click();
  await expect(p.getByText('Boden für Rohrgraben profilgerecht lösen')).toBeVisible();
  await expect(page.locator('.position', { hasText: 'Gleitschienen' })).toContainText('nicht in Summe');

  await page.reload();
  await page.getByRole('link', { name: 'Alle LVs' }).click();
  await expect(page.locator('.lvs a')).toHaveCount(2);
  await expect(page.getByText('nicht dauerhaft')).toHaveCount(0);
});

test('läuft ohne Netz', async ({ page, context }) => {
  await page.goto('');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await beispiel(page, '86');
  await speichere(page);
  await expect(page.getByText('159.871,80 €').first()).toBeVisible();
});

test('Sicherung erstellen und wiederherstellen', async ({ page }) => {
  await beispiel(page, '86');
  await speichere(page);
  await page.goto('#/lvs');
  await expect(page.getByText('Es gibt ungesicherte Änderungen.')).toBeVisible();
  await page.goto('#/mehr');
  await page.getByLabel(/^Passwort \(mind/).fill('Testpasswort 1');
  await page.getByLabel('Passwort wiederholen').fill('Testpasswort 1');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sicherungsdatei erstellen' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^LV-Sicherung_\d{4}-\d\d-\d\d\.lvsicherung$/);
  const pfad = await download.path();
  await page.getByRole('button', { name: 'Ja, Datei ist gespeichert' }).click();
  await expect(page.getByText('Die Sicherung ist vermerkt.')).toBeVisible();

  await page.goto('#/lv/1');
  await page.getByRole('button', { name: 'LV löschen' }).click();
  await page.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(page.getByText('Noch keine LVs vorhanden')).toBeVisible();

  await page.goto('#/mehr');
  await page.locator('input[type=file]').first().setInputFiles(pfad);
  await page.getByLabel('Passwort der Sicherung').fill('falsch falsch');
  await page.getByRole('button', { name: 'Daten ersetzen' }).click();
  await expect(page.getByText('Das Passwort ist falsch')).toBeVisible();
  await page.getByLabel('Passwort der Sicherung').fill('Testpasswort 1');
  await page.getByRole('button', { name: 'Daten ersetzen' }).click();
  await expect(page.getByText('Die Sicherung wurde wiederhergestellt.')).toBeVisible();
  await page.reload();
  await page.goto('#/lvs');
  await expect(page.locator('.lvs a')).toHaveCount(1);
});

test('fehlerhafte und nicht unterstützte Dateien', async ({ page }) => {
  await page.goto('#/import');
  await waehle(page, 'alt.d83', '00        83L');
  await expect(page.getByRole('alert')).toContainText('GAEB 90');
  await waehle(page, 'Geheim.x86', gaebXml(BEISPIEL_LV, '86').replace('<IT>3412.47</IT>', '<IT>3421.47</IT>'));
  await expect(page.getByText('4 Fehler')).toBeVisible();
  await expect(page.getByText('Abweichung -9,00 €').first()).toBeVisible();
  await page.getByRole('button', { name: 'Diagnosebericht anzeigen' }).click();
  await expect(page.locator('pre')).toContainText('gp-abweichung: 1');
  await expect(page.locator('pre')).not.toContainText('Geheim');
});

test('Doppelimport wird gesperrt', async ({ page }) => {
  await beispiel(page, '86'); await speichere(page);
  await beispiel(page, '86');
  await expect(page.getByText('Diese Datei ist bereits als')).toBeVisible();
  await expect(page.getByRole('button', { name: 'LV speichern' })).toHaveCount(0);
});

test('Metadaten bearbeiten', async ({ page }) => {
  await beispiel(page, '86'); await speichere(page);
  await page.getByRole('button', { name: 'Angaben bearbeiten' }).click();
  await page.getByLabel('Jahr').selectOption('2022');
  await page.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expect(page.getByText('Auftrag, Stand 03/2022')).toBeVisible();
});

test('Schemaprüfung mit erfundenem Schema', async ({ page }) => {
  await beispiel(page, '83'); await speichere(page);
  await page.getByRole('button', { name: 'Gegen GAEB-Schema prüfen' }).click();
  await expect(page.getByText('kein passendes Schema')).toBeVisible();
  await page.goto('#/mehr');
  const ns = 'http://www.gaeb.de/GAEB_DA_XML/DA83/3.3';
  await page.locator('input[multiple]').setInputFiles([
    datei('GAEB_DA_XML_Lib_3.3_2021-05.xsd', '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:complexType name="frei"><xs:sequence><xs:any maxOccurs="unbounded" processContents="skip"/></xs:sequence></xs:complexType></xs:schema>'),
    datei('GAEB_DA_XML_83_3.3_2021-05.xsd', `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns="${ns}" targetNamespace="${ns}"><xs:include schemaLocation="GAEB_DA_XML_Lib_3.3_2021-05.xsd"/><xs:element name="GAEB" type="frei"/></xs:schema>`),
  ]);
  await expect(page.getByText('GAEB_DA_XML_83_3.3_2021-05.xsd')).toBeVisible();
  await page.goto('#/lv/1');
  await page.getByRole('button', { name: 'Gegen GAEB-Schema prüfen' }).click();
  await expect(page.getByText('Die Datei entspricht dem Schema')).toBeVisible();
});

test('2.000 Positionen bleiben bedienbar', async ({ page }) => {
  await page.goto('#/import');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const start = Date.now();
  await waehle(page, 'gross.x86', gaebXml(grossesLv(2000), '86'));
  await expect(page.getByText('2.000 Positionen')).toBeVisible();
  const gelesen = Date.now();
  await speichere(page);
  await expect(page.getByText('Titel 1', { exact: true })).toBeVisible();
  console.log(`Lesen ${gelesen - start} ms, Speichern und Anzeigen ${Date.now() - gelesen} ms`);
  await page.getByText('Titel 40', { exact: true }).click();
  await expect(page.locator('.position')).toHaveCount(25);
  expect(Date.now() - start).toBeLessThan(20_000);
});

test('Verbindungen zu fremden Servern sind gesperrt', async ({ page }) => {
  await page.goto('');
  const gesperrt = await page.evaluate(() => fetch('https://beispiel.invalid/').then(() => false, () => true));
  expect(gesperrt).toBe(true);
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')).toContain("connect-src 'self'");
});

test('zweiter Tab erhält verständliche Meldung', async ({ page, context }) => {
  await page.goto('#/lvs');
  await expect(page.getByText('Noch keine LVs vorhanden')).toBeVisible();
  const zwei = await context.newPage();
  await zwei.goto('#/lvs');
  await expect(zwei.getByText('in einem anderen Tab oder Fenster')).toBeVisible();
});

test('kein seitliches Scrollen auf schmalem Handy', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await beispiel(page, '86'); await speichere(page);
  for (const t of ['Baustelleneinrichtung', 'Erdarbeiten', 'Rohrleitungen und Schächte']) await page.getByText(t).click();
  for (const ziel of ['', '#/lvs', '#/import', '#/mehr']) {
    if (ziel) await page.goto(ziel);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), ziel).toBeLessThanOrEqual(0);
  }
});
