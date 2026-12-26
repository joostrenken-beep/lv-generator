/**
 * Jede Stelle im Feld hebt die Datenbank um eine Version (PRAGMA user_version).
 * Bereits veröffentlichte Einträge nie ändern, nur neue anhängen.
 * Geldbeträge und Mengen sind TEXT (Dezimalzahl mit Punkt), nie REAL.
 */
export const MIGRATIONEN: string[] = [
  `
  CREATE TABLE einstellung (schluessel TEXT PRIMARY KEY, wert TEXT NOT NULL);

  CREATE TABLE quell_projekt (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
    ort TEXT NOT NULL DEFAULT '', massnahmenart TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE quell_lv (
    id INTEGER PRIMARY KEY,
    projekt_id INTEGER NOT NULL REFERENCES quell_projekt(id),
    basis_lv_id INTEGER REFERENCES quell_lv(id) ON DELETE SET NULL,
    dateiname TEXT NOT NULL, phase TEXT NOT NULL, version TEXT NOT NULL,
    bezeichnung TEXT NOT NULL,
    preisstand TEXT,                       -- JJJJ-MM
    vergabeart TEXT NOT NULL DEFAULT '',
    preisart TEXT NOT NULL CHECK (preisart IN ('angebot','auftrag','schaetzung','ohne')),
    bieter TEXT NOT NULL DEFAULT '',       -- nur intern, nie in Ausschreibungsausgaben
    vorbemerkungen TEXT NOT NULL DEFAULT '[]',
    summe_angegeben TEXT, summe_gerechnet TEXT NOT NULL,
    anzahl INTEGER NOT NULL,
    importiert_am TEXT NOT NULL,
    datei_hash TEXT NOT NULL UNIQUE, inhalt_hash TEXT NOT NULL
  );
  CREATE INDEX quell_lv_inhalt ON quell_lv(inhalt_hash);

  -- Originaldatei, damit jede Angabe bis zur Quelle nachvollziehbar bleibt.
  CREATE TABLE quell_datei (lv_id INTEGER PRIMARY KEY REFERENCES quell_lv(id) ON DELETE CASCADE, inhalt BLOB NOT NULL);

  CREATE TABLE quell_gliederung (
    id INTEGER PRIMARY KEY,
    lv_id INTEGER NOT NULL REFERENCES quell_lv(id) ON DELETE CASCADE,
    eltern_id INTEGER REFERENCES quell_gliederung(id) ON DELETE CASCADE,
    reihenfolge INTEGER NOT NULL, oz TEXT NOT NULL, bezeichnung TEXT NOT NULL,
    ist_los INTEGER NOT NULL, hinweise TEXT NOT NULL DEFAULT '[]', summe TEXT
  );
  CREATE INDEX quell_gliederung_lv ON quell_gliederung(lv_id);

  CREATE TABLE quell_position (
    id INTEGER PRIMARY KEY,
    lv_id INTEGER NOT NULL REFERENCES quell_lv(id) ON DELETE CASCADE,
    gliederung_id INTEGER NOT NULL REFERENCES quell_gliederung(id) ON DELETE CASCADE,
    reihenfolge INTEGER NOT NULL, oz TEXT NOT NULL,
    kurztext TEXT NOT NULL, langtext TEXT NOT NULL,
    menge TEXT, einheit TEXT NOT NULL, ep TEXT, gp TEXT,
    art TEXT NOT NULL, pauschal INTEGER NOT NULL, in_summe INTEGER NOT NULL,
    grundgruppe TEXT, nachlass_prozent TEXT,
    bieterangaben TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX quell_position_lv ON quell_position(lv_id);
  CREATE INDEX quell_position_gl ON quell_position(gliederung_id);

  CREATE TABLE import_meldung (
    id INTEGER PRIMARY KEY,
    lv_id INTEGER NOT NULL REFERENCES quell_lv(id) ON DELETE CASCADE,
    schwere TEXT NOT NULL, code TEXT NOT NULL, text TEXT NOT NULL, oz TEXT, zeile INTEGER
  );
  CREATE INDEX import_meldung_lv ON import_meldung(lv_id);

  CREATE TABLE schema_datei (name TEXT PRIMARY KEY, inhalt BLOB NOT NULL);
  `,
  `
  ALTER TABLE quell_position ADD COLUMN seite INTEGER;   -- Fundstelle im PDF
  ALTER TABLE quell_datei ADD COLUMN erkannt TEXT;       -- vom Nutzer geprüfter Stand der PDF-Erkennung (JSON)
  -- Höchstens eine angefangene PDF-Prüfung, damit beim Schließen der App nichts verloren geht.
  CREATE TABLE pdf_entwurf (
    id INTEGER PRIMARY KEY CHECK (id = 1), dateiname TEXT NOT NULL, inhalt BLOB NOT NULL,
    erkannt TEXT NOT NULL, ersetzt_lv_id INTEGER REFERENCES quell_lv(id) ON DELETE CASCADE
  );
  `,
];
