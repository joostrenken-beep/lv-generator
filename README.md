# LV-Generator für Kanalbau und Kanalsanierung

Browser-App fürs Handy. Liest Leistungsverzeichnisse im Format GAEB DA XML (X83, X84, X86) oder als PDF mit
Text ein, prüft Summen und legt sie in einer Datenbank auf dem Gerät ab. PDF-Dateien werden vor dem Speichern in einer
Prüfansicht kontrolliert; Scans ohne Textebene werden abgelehnt. Positionen lassen sich suchen,
zusammenfassen und preislich auswerten. Neue LVs für offene Bauweise, Kanalsanierung oder beides zusammen entstehen aus Plan oder Haltungsliste und geführten
Fragen; die Rechenwerte sind Annahmen und fachlich zu prüfen. Ausgabe als GAEB X83, Word und PDF ohne Preise
sowie als interne Excel-Datei mit Preisen, Formeln und Herkunft. Neue Positionen ohne Quelle erhalten einen Langtext
aus `regeln/langtexte.yaml`, der zu bestätigen ist. Vorlagen lassen sich in der App ändern und freigeben.

Ein Prüfbericht nennt vor der Ausgabe fehlende Angaben, Widersprüche, Reste aus alten Projekten, Produktnamen und
nicht freigegebene Normverweise. Über die freiwillige Copilot-Brücke lassen sich Texte per Zwischenablage formulieren: Die App ersetzt
Namen, Orte und Beträge durch Platzhalter, zeigt den ganzen Text und übernimmt Antworten nur nach Bestätigung.
Eine Kurzanleitung steht in der App unter „Mehr“.

**Datenschutz:** LVs, Preise und Projekte bleiben auf dem Gerät. Die App verbindet sich mit keinem anderen Server und
nutzt selbst keine KI. Dieses Repository ist öffentlich und enthält ausschließlich erfundene Beispieldaten. Bitte niemals echte
LVs hochladen, auch nicht in Issues.

## Auf dem Handy installieren

1. Adresse der App öffnen: iPhone in Safari, Android in Chrome.
2. „Zum Home-Bildschirm“ (iPhone: Teilen-Menü) bzw. „App installieren“ wählen.
3. App immer über das neue Symbol starten. Browser und Symbol können getrennte Datenbestände haben.
4. Regelmäßig unter „Mehr“ eine Sicherung erstellen.

## Entwicklung

    npm install
    npm run dev
    npm test
    npm run build && npm run e2e

Regeln und Architektur stehen in `CLAUDE.md`.
