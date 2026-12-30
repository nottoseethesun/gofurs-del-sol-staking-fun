/**
 * Word of a new build of the client, from the command that built it to the
 * app that runs.
 *
 * The app holds the client's files in memory (`lib/http/page-files.ts`).
 * `npm run build-and-start` builds them again as their source changes. So
 * it tells the app, and the app reads them again, without being started
 * again.
 *
 * The word goes through the channel that Node.js can open between a
 * program and one that it starts (`startWithChannel` in
 * `process-host.ts`). Only that command opens one. An app that was started
 * in any other way has none, and hears nothing. Nor can anything else
 * reach it there: the channel has no address and no port. The word says
 * only that there is a build. The app reads its own list of files, from
 * its own folder.
 *
 * @module
 */

/** The word itself. */
const CLIENT_BUILT = "client built";

/** A program that can be told something. */
export interface Hearer {
  /** Tells it. A program that has ended meanwhile hears nothing. */
  readonly send: (word: string) => void;
}

/** The process that hears it, as far as this module uses it. */
export interface HearingProcess {
  readonly on: (event: "message", listener: (word: unknown) => void) => unknown;
  /** The channel; none in a program that was started without one. */
  readonly channel?: { readonly unref: () => void } | undefined;
}

/**
 * Tells an app that its client was built again.
 *
 * @param app - The app that runs.
 */
export function tellClientBuilt(app: Hearer): void {
  app.send(CLIENT_BUILT);
}

/**
 * Hears of each new build of the client. Word that came before this was
 * called is heard now.
 *
 * @param process - The app's process.
 * @param listener - Hears of each.
 */
export function onClientBuilt(
  process: HearingProcess,
  listener: () => void,
): void {
  process.on("message", (word) => {
    if (word === CLIENT_BUILT) {
      listener();
    }
  });
  /*- An open channel that is listened to keeps a program from its end. An
      app that has shut down is to end all the same. */
  process.channel?.unref();
}
