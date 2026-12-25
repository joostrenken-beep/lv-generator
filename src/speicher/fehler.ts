/** Fehler mit deutscher Meldung, die dem Nutzer unverändert gezeigt werden darf. */
export class Datenfehler extends Error {
  constructor(text: string) { super(text); this.name = 'Datenfehler'; }
}
