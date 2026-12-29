/** Thrown for every filter validation failure. Messages never contain filter values or row data. */
export class FilterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FilterError";
  }
}
