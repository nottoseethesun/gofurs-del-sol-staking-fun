/**
 * How often the prices in US dollars are asked for: one of a few
 * choices, which the page's Settings menu offers.
 *
 * `config/defaults/prices.json` gives the choices, and the one that
 * stands until the person picks another. The pick is saved, and stands
 * at the next start too (`lib/config/saved-settings.ts`). It takes
 * hold at once: the keeper of the prices asks for it each time it
 * weighs whether they are old (`usd-prices.ts`).
 *
 * @module
 */
import { UserError } from "../user-error.ts";

/** How often the prices are asked for, and what else can be picked. */
export interface PriceFrequencyView {
  /** The minutes from one asking to the next. */
  readonly minutes: number;
  /** What can be picked, in minutes, the shortest first. */
  readonly choices: ReadonlyArray<number>;
}

/** What the frequency is made from. */
export interface PriceFrequencyDeps {
  /** What the settings files say. */
  readonly settings: {
    /** The minutes that stand until the person picks others. */
    readonly updateMinutes: number;
    /** What can be picked, in minutes. */
    readonly updateChoices: ReadonlyArray<number>;
  };
  /** What the person picked before; `undefined` when nothing was. */
  readonly saved: number | undefined;
  /** Saves a pick. */
  readonly save: (minutes: number) => Promise<void>;
}

/** How often the prices are asked for. */
export interface PriceFrequency {
  /** What stands now. */
  readonly view: () => PriceFrequencyView;
  /** How long a price is kept before it is asked for again, in ms. */
  readonly cacheMs: () => number;
  /**
   * Picks another of the choices.
   *
   * @returns What stands from now on.
   * @throws {UserError} When it is none of the choices, or could not
   *   be saved.
   */
  readonly pick: (minutes: number) => Promise<PriceFrequencyView>;
}

/**
 * Makes the frequency.
 *
 * @param deps - The choices, the saved pick, and how one is saved.
 * @returns It. A saved pick that is no longer among the choices does
 *   not stand.
 */
export function createPriceFrequency(deps: PriceFrequencyDeps): PriceFrequency {
  const choices = deps.settings.updateChoices.toSorted(
    (one, other) => one - other,
  );
  let minutes =
    deps.saved !== undefined && choices.includes(deps.saved)
      ? deps.saved
      : deps.settings.updateMinutes;
  const view = (): PriceFrequencyView => ({ minutes, choices });
  return {
    view,
    cacheMs: () => minutes * 60_000,
    pick: async (picked) => {
      if (!choices.includes(picked)) {
        throw new UserError(
          "The prices can be updated every so many minutes: " +
            `${choices.join(", ")}.`,
        );
      }
      await deps.save(picked);
      minutes = picked;
      return view();
    },
  };
}
