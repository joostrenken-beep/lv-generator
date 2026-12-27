/** Kurzanleitung, eine Quelle für Anzeige und PDF. Höchstens zwei Seiten, siehe tests/unit/anleitung.test.ts. */
export const ANLEITUNG: { titel: string; punkte: string[] }[] = [
  { titel: 'Einrichten', punkte: [
    'Öffnen Sie die Adresse der App auf dem iPhone in Safari, auf Android in Chrome. Wählen Sie „Zum Home-Bildschirm“ oder „App installieren“ und starten Sie die App danach immer über das Symbol.',
    'Alle LVs, Preise und Maßnahmen liegen nur auf diesem Gerät. Erstellen Sie deshalb regelmäßig unter Mehr eine Sicherung. Ohne das Passwort lässt sie sich nicht öffnen.',
    'Klären Sie vor dem ersten echten LV intern, ob Sie Bieterpreise auf diesem Gerät speichern dürfen.',
  ] },
  { titel: 'LVs einlesen', punkte: [
    'Tippen Sie auf Einlesen und wählen Sie eine GAEB-Datei (X83, X84, X86) oder ein PDF mit Text. Eingescannte PDF ohne Text lehnt die App ab.',
    'Prüfen Sie Projektname, Preisstand und Preisart. Angebote und Auftrag derselben Maßnahme brauchen denselben Projektnamen, denn je Projekt zählt ein Preis.',
    'Beim PDF vergleichen Sie die erkannten Positionen mit der Seite. Gelb markierte Felder sind unsicher.',
    'Unter Suche finden Sie Positionen und Preise. Fassen Sie gleiche Leistungen zusammen, damit der Median alle Preise nutzt.',
  ] },
  { titel: 'Neues LV erstellen', punkte: [
    'Legen Sie unter Erstellen eine Maßnahme an.',
    'Haltungen: Tippen Sie den Kanal im Plan an, laden Sie eine Haltungsliste oder tragen Sie die Werte ein. Für die Sanierung wählen Sie je Haltung Schlauchliner oder Reparatur.',
    'Beantworten Sie die Fragen. Mit „noch unbekannt“ bleibt eine Angabe offen und erscheint später als offener Punkt.',
    'Tippen Sie auf „LV erstellen“. Zu jeder Position sehen Sie Grund, Quelle, Preis und Rechenweg der Menge.',
    'Achten Sie auf die Marken: „neu, Text prüfen“ heißt, dass der Text aus einer Vorlage stammt. „Preis angenommen“ ist kein Marktpreis. „KI-Text“ stammt von Copilot.',
    'Nach geänderten Angaben tippen Sie auf „Neu berechnen“. Ihre Änderungen von Hand bleiben erhalten. „Rückgängig“ holt den vorigen Stand zurück.',
  ] },
  { titel: 'Prüfen und ausgeben', punkte: [
    'Füllen Sie unter Ausgeben das Deckblatt und die Vorbemerkungen aus.',
    'Rote Punkte im Prüfbericht verhindern die Ausgabe. Sie klären sie direkt darunter bei „Positionen hier klären“.',
    'Gelbe Hinweise sehen Sie durch und haken sie ab. Dazu gehören Widersprüche, Reste aus alten Projekten, Produktnamen und Normverweise.',
    'GAEB X83, Word und PDF enthalten keine Preise, Bieter oder Quellen. Die Excel-Datei enthält sie und ist nur für den internen Gebrauch.',
  ] },
  { titel: 'Copilot nutzen (freiwillig)', punkte: [
    'Öffnen Sie in der Maßnahme die Copilot-Brücke, wählen Sie die Aufgabe und erstellen Sie den Text. Namen, Orte und Beträge ersetzt die App durch Platzhalter.',
    'Lesen Sie den Text vor dem Kopieren vollständig. Namen ohne Anrede erkennt die App nicht. Tragen Sie sie unter Mehr ein und erstellen Sie den Text neu.',
    'Fügen Sie den Text in Copilot ein, kopieren Sie die ganze Antwort zurück und tippen Sie auf „Antwort prüfen“.',
    'Vergleichen Sie jeden Vorschlag und übernehmen oder verwerfen Sie ihn einzeln. Ohne Ihre Bestätigung ändert sich nichts.',
  ] },
  { titel: 'Eigene Vorgaben', punkte: [
    'Unter Mehr ändern und bestätigen Sie Rechenwerte, Preisannahmen und Langtextvorlagen. Die mitgelieferten Werte sind Annahmen und fachlich zu prüfen.',
    'Dort laden Sie auch Preisindex und GAEB-Schemadateien und pflegen die Listen für Produktnamen und Normen.',
  ] },
];
export const ANLEITUNG_SCHLUSS = 'Jedes Ergebnis ist ein Entwurf. Die fachliche und vergaberechtliche Prüfung bleibt beim Ingenieur.';
