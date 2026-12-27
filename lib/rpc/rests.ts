/**
 * The rests of the rpc endpoints: how long each of them is to be asked
 * nothing, after it has refused a request for coming too soon (HTTP
 * 429).
 *
 * - **A rest is for every caller**, in every order of the endpoints: the
 *   limits count the requests of this computer, whoever they are made
 *   for.
 * - **An endpoint can name the rest itself** (`Retry-After`). Else it is
 *   `retryAfterFallbackSeconds`.
 * - **The rest doubles with each refusal in a row**, up to
 *   `maxRateLimitPenaltyMs`. Requests sent together can be refused
 *   together, and that is one refusal: the next in a row is one that
 *   comes after the rest.
 * - **A long rest is not waited out.** An endpoint can ask for an hour,
 *   while the others stand idle. So a rest longer than the settings'
 *   own puts the endpoint out of service until it is over, and the
 *   decider goes on to the next one (`selection.ts`).
 * - **No rest is longer than an hour.** A `Retry-After` can be a mistake,
 *   such as a date in seconds. The endpoint is asked again then, and can
 *   ask for another rest.
 *
 * @module
 */
import type { RequestSettings } from "../config/rpc-settings.ts";

/** The rest an endpoint takes. */
interface Rest {
  /** The refusals in a row, each after the rest of the one before. */
  readonly streak: number;
  /** When the rest is over, in the clock's milliseconds. */
  readonly until: number;
}

/** The rests of the endpoints, each by its endpoint's id. */
export interface Rests {
  /**
   * Notes that an endpoint refused a request for coming too soon.
   *
   * @param id - The endpoint.
   * @param retryAfterMs - The rest it named; `null` for none.
   * @param askedAt - When the request was sent.
   */
  readonly refused: (
    id: string,
    retryAfterMs: number | null,
    askedAt: number,
  ) => void;
  /** Notes that it answered a request, and when that was sent. */
  readonly answered: (id: string, askedAt: number) => void;
  /** How long its rest still lasts, in milliseconds; 0 for none. */
  readonly leftMs: (id: string) => number;
  /**
   * What is said of an endpoint whose rest is too long to be waited out,
   * such as `asks for a rest of 30 min`; `null` for any other.
   */
  readonly long: (id: string) => string | null;
}

/** The settings of a rest. */
export type RestSettings = Pick<
  RequestSettings,
  "retryAfterFallbackSeconds" | "maxRateLimitPenaltyMs"
>;

/** The longest rest there is, in milliseconds. */
const LONGEST_REST_MS = 60 * 60_000;

/**
 * Begins the record of the rests.
 *
 * @param settings - How long a rest is.
 * @param now - The clock, in milliseconds.
 * @returns The record, with no endpoint at rest.
 */
export function createRests(settings: RestSettings, now: () => number): Rests {
  const { maxRateLimitPenaltyMs } = settings;
  const fallbackMs = settings.retryAfterFallbackSeconds * 1_000;
  const rests = new Map<string, Rest>();
  const untilOf = (id: string): number => rests.get(id)?.until ?? 0;
  const leftMs = (id: string): number => Math.max(0, untilOf(id) - now());
  return {
    refused: (id, retryAfterMs, askedAt) => {
      const before = rests.get(id) ?? { streak: 0, until: 0 };
      const streak = askedAt < before.until ? before.streak : before.streak + 1;
      const named = retryAfterMs ?? fallbackMs;
      const rest = Math.min(
        named * 2 ** (streak - 1),
        Math.max(named, maxRateLimitPenaltyMs),
        LONGEST_REST_MS,
      );
      rests.set(id, { streak, until: Math.max(before.until, now() + rest) });
    },
    answered: (id, askedAt) => {
      /*- An answer to a request that was sent before the rest was over
       *  says nothing of it. */
      if (askedAt >= untilOf(id)) {
        rests.delete(id);
      }
    },
    leftMs,
    long: (id) => {
      const left = leftMs(id);
      return left > Math.max(fallbackMs, maxRateLimitPenaltyMs)
        ? `asks for a rest of ${Math.ceil(left / 60_000)} min`
        : null;
    },
  };
}
