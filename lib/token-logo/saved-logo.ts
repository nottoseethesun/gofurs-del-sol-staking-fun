/**
 * The token's mark: what the page puts in front of an amount of the
 * staked token.
 *
 * The mark is the coin's logo when the build saved one, and the
 * token's symbol as text, such as `$gofurs`, when it did not. No code
 * holds the image. {@link tokenMarkGetter} looks for the saved logo
 * once, when the app starts, and builds a getter that answers with a
 * string either way: the address the page asks for the image by, or
 * the text. An address always begins with a slash, and the text never
 * does (`config/defaults/token-logo.json` refuses one that would), so
 * the page can tell the two apart ({@link isLogoAddress}).
 *
 * @module
 */
import type { Log } from "../log/log.ts";
import { logoProblem, type LogoLimits } from "./png.ts";

/** What the getter is built from. */
export interface TokenMarkDeps {
  /** Reads the saved logo's bytes; `null` when no logo is saved. */
  readonly read: () => Promise<Uint8Array | null>;
  /** The address the page asks for the saved logo by. */
  readonly address: string;
  /** What stands in front of an amount when no logo is saved. */
  readonly text: string;
  /** What a logo must keep within. */
  readonly limits: LogoLimits;
  /** The log. */
  readonly log: Log;
}

/**
 * Tells a logo's address from the text that stands in for a logo.
 *
 * @param mark - What the getter answered.
 * @returns `true` when it is the address of an image.
 */
export function isLogoAddress(mark: string): boolean {
  return mark.startsWith("/");
}

/**
 * Looks for the saved coin logo, once, and builds the getter of the
 * token's mark. The app calls this when it starts.
 *
 * @param deps - Where the saved logo is, the address it is served at,
 *   and the text that stands in for it.
 * @returns The getter. It answers with the saved logo's address when a
 *   usable logo was found, and with the text otherwise.
 */
export async function tokenMarkGetter(
  deps: TokenMarkDeps,
): Promise<() => string> {
  const text = (): string => deps.text;
  let bytes: Uint8Array | null;
  try {
    bytes = await deps.read();
  } catch (error) {
    deps.log.warn(
      `[staking] the saved coin logo cannot be read (${String(error)}): ` +
        `amounts show ${deps.text}`,
    );
    return text;
  }
  if (bytes === null) {
    deps.log.warn(
      `[staking] no coin logo is saved: amounts show ${deps.text}. ` +
        "npm run build fetches it.",
    );
    return text;
  }
  const problem = logoProblem(bytes, deps.limits);
  if (problem !== null) {
    deps.log.warn(
      `[staking] the saved coin logo is not used, as ${problem}: ` +
        `amounts show ${deps.text}`,
    );
    return text;
  }
  return () => deps.address;
}
