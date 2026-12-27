/**
 * The logo of a token, as the build saved it, if it did.
 *
 * No code holds the image. The app looks for each token's saved logo once,
 * when it starts. It then tells the page the address it serves the logo
 * at, or that it has none. A browser stores a copy of a logo, and goes on
 * to show that where the app has none (`app/staking/ui/token-logos.ts`).
 *
 * @module
 */
import type { Log } from "../log/log.ts";
import { logoProblem, type LogoLimits } from "./png.ts";

/** What the look for a saved logo needs. */
export interface SavedLogoDeps {
  /** What the log calls the logo, such as `the coin's logo`. */
  readonly name: string;
  /** Reads the saved logo's bytes; `null` when no logo is saved. */
  readonly read: () => Promise<Uint8Array | null>;
  /** The address the page asks for the saved logo by. */
  readonly address: string;
  /** What the page shows without the logo, as the log says it. */
  readonly instead: string;
  /** What a logo must keep within. */
  readonly limits: LogoLimits;
  /** The log. */
  readonly log: Log;
}

/**
 * Looks for a token's saved logo. The app calls this once for each logo,
 * when it starts.
 *
 * @param deps - Where the saved logo is, and the address it is served at.
 * @returns The address; `null` when no usable logo is saved, which the log
 *   then says.
 */
export async function savedLogoAddress(
  deps: SavedLogoDeps,
): Promise<string | null> {
  const { name, log } = deps;
  const shown = `a browser that stores no copy of it shows ${deps.instead}`;
  let bytes: Uint8Array | null;
  try {
    bytes = await deps.read();
  } catch (error) {
    log.warn(`[staking] ${name} cannot be read (${String(error)}): ${shown}`);
    return null;
  }
  if (bytes === null) {
    log.warn(
      `[staking] ${name} is not saved: ${shown}. npm run build fetches it.`,
    );
    return null;
  }
  const problem = logoProblem(bytes, deps.limits);
  if (problem !== null) {
    log.warn(`[staking] ${name} is not used, as ${problem}: ${shown}`);
    return null;
  }
  return deps.address;
}
