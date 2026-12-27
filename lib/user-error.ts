/**
 * The base class for errors whose message is written for the person
 * using an app. Examples are an amount to correct, a transaction that is
 * on its way already, and a settings file to repair. Each module's own
 * error class extends the base class. So a server answers any of them
 * with that error's own message. It answers every other error with a
 * generic one that leaks nothing (`lib/http/respond.ts`).
 *
 * @module
 */

/** An error whose message is meant for the person using an app. */
export class UserError extends Error {
  override readonly name: string = "UserError";

  /**
   * @param message - What went wrong, in the user's terms.
   * @param status - The HTTP status that reports it. It is 400 for a
   *   request to correct. It is 500 for what whoever runs the app must
   *   put right.
   */
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
  }
}
