# LV-Generator

Browser-App (TypeScript, React, Vite), die vollständig auf dem Handy läuft: liest bepreiste LVs für Kanalbau und
Kanalsanierung ein, baut eine Positions- und Preisdatenbank auf und erstellt neue LVs. Nutzer sind Bauingenieure
einer Stadtentwässerung. Netz: Trennsystem (Schmutz- und Regenwasser), keine Mischwasserkanäle.
Oberfläche, Ausgaben, Fehlermeldungen und Bezeichner im Code sind deutsch. Zahlenformat 1.234,56 €.

## Grundregeln (haben Vorrang)

- **Keine echten Daten.** Nur mit erfundenen LVs aus `src/beispiel/` entwickeln und testen. Echte LVs,
  Sicherungen oder Datenbanken nie lesen und nie einchecken. Das Repository ist öffentlich.
- **Keine Cloud-KI, keine fremden Server.** Einzige KI ist Microsoft Copilot über die Zwischenablage (Copilot-Brücke).
  CSP und Sperre in `src/netzsperre.ts` nicht lockern; jeder neue Worker importiert sie zuerst.
- **Ohne KI voll nutzbar.** Alles funktioniert regelbasiert.
- **Nichts erfinden.** Positionen stammen aus einem Quell-LV oder sind als „neu, Text prüfen“ markiert. Fehlt
  im neuen LV ein Marktpreis, gilt ein Wert aus `regeln/preisannahmen.yaml`, immer als „Preis angenommen“ markiert und als
  Lücke gemeldet (Entscheidung des Nutzers). Annahmen nie als Quell- oder Marktpreis ausgeben, nie in Mediane einrechnen.
  Langtexte solcher Positionen kommen aus `regeln/langtexte.yaml` (`lv/langtext.ts`), eigene Formulierungen ohne Normen; unbekannte Werte lassen die
  Zeile entfallen, jeder Text ist zu bestätigen, einzeln oder über die Freigabe der
  Vorlage (`langtextvorlage`, gilt nur für genau diesen Wortlaut und nur für Positionen, deren Text unverändert aus der Vorlage stammt). Abweichungen anzeigen, nie still korrigieren.
- **Alles rückverfolgbar:** Quell-LV, OZ, Jahr, EP und Grund der Aufnahme.
- **Keine Preise in der Ausschreibung.** X83, Word und PDF enthalten weder Preise noch Bieter noch Herkunft noch
  interne Markierungen. Mit Tests absichern.
- **Normen und Regelwerte nicht aus dem Gedächtnis.** Sie liegen in Konfigurationsdateien mit Status
  „fachlich zu prüfen“; unbekannte Werte bleiben leer.

## Befehle

    npm run dev        Entwicklung
    npm run build      Typprüfung und Build nach dist/
    npm test           Unit-Tests (Vitest)
    npm run e2e        Browsertests im Handyformat; prüfen dist/, also vorher bauen
    npm run testdaten -- <Ordner>   erfundene Dateien schreiben (Ordner außerhalb des Repos)

`tests/gegenprobe_pygaeb.py` rechnet diese Dateien mit einer fremden Bibliothek nach.

## Architektur

- `src/kern/` reine Fachlogik ohne Oberfläche und Browser, für eine spätere PC-App wiederverwendbar.
  `gaeb/importer.ts` (XML → `LvDokument`), `summen.ts`, `verknuepfung.ts` (X84 ↔ X83), `schema.ts` (XSD), `diagnose.ts`.
- `src/kern/pdf/` `zeilen.ts` (Textstücke → Zeilen, Kopf-/Fußzeilen und Überträge entfernen), `erkennung.ts` (Zeilen →
  `ErkanntesLv` mit unsicheren Feldern → `LvDokument`). Reine Regeln. `src/pdf/` kapselt pdf.js.
  Gespeichert wird der vom Nutzer geprüfte Stand (`quell_datei.erkannt`), nie eine erneute Erkennung.
  Sammelgruppen: Nummer ohne Menge mit tieferen Nummern darunter wird erkannt; auf gleicher Nummernstufe nur Vorschlag
  (`koennteGruppeSein`), der Nutzer entscheidet. Die OZ bleibt dabei unverändert.
  Preisart ist bei PDF bewusst Pflichtauswahl. Neue Layouts immer mit erfundenem PDF und Test ergänzen.
- `src/kern/katalog/` Einordnung (Leistungsbereich, Merkmale), Gruppierungsvorschläge; Wortlisten und Grenzwerte in
  `regeln/merkmale.yaml` (Status „fachlich zu prüfen“). Handeingaben haben Vorrang und bleiben bei Neuberechnung erhalten.
  Andere Einheit, Nennweite oder Tiefenstufe, auch nur einseitig bekannt, wird nie gemeinsam vorgeschlagen.
  Ändert sich das Programm der Einordnung: `EINORDNUNG_FASSUNG` in `src/speicher/katalog.ts` erhöhen.
- `src/kern/preise/` Median (ein Wert je Projekt), Preisindex. Verschiedene Basisjahre nie mischen.
- `src/kern/lv/` neues LV: `regelwerk.ts` liest `regeln/fragen.yaml`, `mengen.yaml`, `leistungen.yaml` und prüft alle Verweise;
  `formel.ts` (eigener Parser, kein eval), `berechnung.ts` (Antworten + Haltungen → Leistungen, Mengen, Rechenweg, offene Punkte),
  `auswahl.ts` (Quellposition und Alternativen), `plan.ts` (Messen im Plan), `haltungsliste.ts` (CSV/Excel).
  Unbekannte Werte ergeben eine leere Menge, nie 0. Zwischengrößen auf 3, Teilmengen auf 2 Stellen gerundet, damit der
  angezeigte Rechenweg aufgeht. Zahlen in `mengen.yaml` sind Annahmen; der Nutzer ändert und bestätigt sie in der App.
  Der Arbeitsstand eines Projekts ist ein JSON-Dokument (`stand.ts`), der Verlauf speichert ganze Stände für „Rückgängig“.
  Sanierung: Das Verfahren steht je Haltung (`verfahren`; fehlt es, gilt offene Bauweise). `fuer` in `leistungen.yaml` bestimmt, für welche
  Verfahren eine Leistung gilt; Mengen, Summen und geschätzte Bauzeit rechnen nur mit diesen Haltungen. Fragen und Abschnitte hängen über
  `wenn: {verfahren: …}` bzw. `kombiniert` an der Haltungsliste (`mitVerfahren`). Lose = Kanalart × Bauweise.
  Neuberechnung erhält Handänderungen (`hand`), eigene und gelöschte Positionen.
- `src/kern/ausgabe/` `modell.ts` (`AusschreibungsLv`: Datenstand ohne Preis, Bieter, Herkunft, interne Markierung), `x83.ts`, `word.ts`,
  `pdf.ts` bekommen nur dieses Modell; `excel.ts` ist die einzige Ausgabe mit Preisen und auf jedem Blatt als „intern, vertraulich“
  gekennzeichnet. `pruefung.ts` sperrt X83/Word/PDF bei fehlenden Angaben, ungeprüften neuen Texten, Bieter- und Quellnamen und
  Geldbeträgen. Jede X83 wird vor der Ausgabe zurückgelesen und verglichen. `tests/unit/ausgabe.test.ts` durchsucht alle
  Dateien samt Metadaten nach eingeschleusten Kennwerten; neue interne Felder dort ergänzen. Word und PDF erst bei Bedarf laden.
  Prüfbericht: Regeln in `regeln/pruefung.yaml` (Status „fachlich zu prüfen“), Textmuster in `fundstellen.ts`. Hinweise sperren nichts; der Nutzer
  hakt sie ab (`Stand.gesehen`, gilt nur für Text und Stellen genau dieses Befunds). Normverweise gelten erst nach Freigabe durch den Nutzer.
- `src/kern/copilot/` Copilot-Brücke: `tarnung.ts` (Platzhalter), `bruecke.ts` (Anfrage, Antwort prüfen, Vergleich). `KiKanal` ist die Schnittstelle für eine
  spätere, von der IT freigegebene Anbindung; umgesetzt ist nur die Zwischenablage. In die Anfrage nur aufnehmen, was `Material` vorsieht: keine Preise, Mengen,
  Quellen, Schachtnamen, Freitextantworten. Neue Datenfelder mit Namen in `bekannte()` (`src/speicher/copilot.ts`) ergänzen und im Test `copilot.test.ts` einschleusen.
  Übernommene Texte tragen `kiText`, sind immer neu zu bestätigen und intern als „KI-Text“ markiert, nie in X83, Word oder PDF.
- `src/kern/anleitung.ts` Kurzanleitung für App und PDF, höchstens zwei Seiten (Test). Bei geänderter Bedienung anpassen.
- `src/speicher/` `dienst.ts`, `katalog.ts`, `projekt.ts`, `ausgabe.ts` und `copilot.ts` sind die einzigen Stellen mit SQL. Läuft in `worker.ts`; die Oberfläche nutzt `client.ts`.
  Ablage: SQLite im privaten Dateisystem des Browsers (OPFS), nur ein Tab gleichzeitig.
- `src/ui/` React ohne weitere Bibliotheken, Navigation über den URL-Hash.
- `src/beispiel/generator.ts` rechnet Summen absichtlich unabhängig vom Rechenkern (BigInt in Cent).

Regeln: Geld und Mengen als `Dez` (decimal.js), in SQLite als TEXT, nie `number`. Veröffentlichte Einträge in
`migrationen.ts` nie ändern, nur anhängen. Meldungscodes landen im Diagnosebericht und dürfen keine Inhalte enthalten.

## GAEB-Schema

Die geschriebene X83 und die erfundenen Testdateien (83, 84, 86) sind am offiziellen Schema gültig: X83 in 3.3 (2021-05),
Testdateien in 3.2, 3.3 und 3.4. Die Schemadateien (gaeb.de → Service → Downloads → GAEB-Datenaustausch, © DIN) nicht einchecken.
Nach Änderungen an `x83.ts` oder am Generator beide Testläufe mit `GAEB_XSD=/pfad/mit/xsd` starten, sonst wird dieser Teil übersprungen.
Annahmen beim Lesen: Bedeutung von `ALNGroupNo`/`ALNSerNo` (Grund-/Alternativposition), `HourIt`, `NotAppl`, `Remark`, `PerfDescr`.

## Etappen

1. Grundgerüst und GAEB-Import (umgesetzt, Abnahme offen) · 2. Datenbank, Suche, Preise (umgesetzt, Abnahme offen) · 3. Dialog, Plan und LV offene Bauweise (umgesetzt mit Annahmen, Abnahme offen) ·
4. Export (umgesetzt, Abnahme offen) · 5. Sanierung (umgesetzt mit Annahmen, Abnahme offen) · 6. PDF-Import (vorgezogen, umgesetzt, Abnahme offen) · 7. Copilot-Brücke, Prüfbericht, Anleitung (umgesetzt, Abnahme offen).
Nach jeder Etappe Tests zeigen und auf Freigabe warten.
