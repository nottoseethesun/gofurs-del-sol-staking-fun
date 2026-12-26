/**
 * Tests of how often the prices in US dollars are asked for
 * (`lib/prices/price-frequency.ts`): the choices, the one that stands,
 * and a pick, which stands once it is saved.
 *
 * No minutes here are the shipped ones. So code with a shipped figure
 * typed in fails.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createPriceFrequency,
  type PriceFrequency,
} from "../lib/prices/price-frequency.ts";
import { UserError } from "../lib/user-error.ts";

/** What the settings say, their choices in no order. */
const SETTINGS = { updateMinutes: 30, updateChoices: [90, 7, 30] };

/** The same choices, the shortest first, as the page is given them. */
const CHOICES = [7, 30, 90];

/** A frequency, and the picks it saved. */
interface Kept {
  readonly frequency: PriceFrequency;
  readonly saved: ReadonlyArray<number>;
}

/**
 * Makes a frequency that notes each pick it saves.
 *
 * @param before - What the person picked before; none when omitted.
 * @returns The frequency, and its saves.
 */
function frequencyOver(before?: number): Kept {
  const saved: Array<number> = [];
  const frequency = createPriceFrequency({
    settings: SETTINGS,
    saved: before,
    save: async (minutes) => {
      saved.push(minutes);
    },
  });
  return { frequency, saved };
}

describe("createPriceFrequency", () => {
  test("goes by the settings until the person picks, and gives the choices in order", () => {
    const { frequency, saved } = frequencyOver();
    assert.deepEqual(frequency.view(), { minutes: 30, choices: CHOICES });
    assert.equal(frequency.cacheMs(), 1_800_000);
    assert.deepEqual(saved, []);
  });

  test("goes by what the person picked before, when it is still a choice", () => {
    assert.equal(frequencyOver(90).frequency.cacheMs(), 5_400_000);
    const { frequency, saved } = frequencyOver(10);
    assert.deepEqual(frequency.view(), { minutes: 30, choices: CHOICES });
    assert.deepEqual(saved, []);
  });

  test("a pick is saved, and stands from then on", async () => {
    const { frequency, saved } = frequencyOver();
    assert.deepEqual(await frequency.pick(7), {
      minutes: 7,
      choices: CHOICES,
    });
    assert.deepEqual(saved, [7]);
    assert.equal(frequency.cacheMs(), 420_000);
    assert.deepEqual(frequency.view(), { minutes: 7, choices: CHOICES });
  });

  test("a pick that is no choice is refused with the choices, and nothing is saved", async () => {
    const { frequency, saved } = frequencyOver();
    await assert.rejects(frequency.pick(8), (error: unknown) => {
      assert.ok(error instanceof UserError);
      assert.equal(
        error.message,
        "The prices can be updated every so many minutes: 7, 30, 90.",
      );
      return true;
    });
    assert.deepEqual(saved, []);
    assert.equal(frequency.view().minutes, 30);
  });

  test("a pick that cannot be saved does not stand", async () => {
    const frequency = createPriceFrequency({
      settings: SETTINGS,
      saved: undefined,
      save: async () => {
        throw new UserError("The setting could not be saved.", 500);
      },
    });
    await assert.rejects(frequency.pick(7), /could not be saved/);
    assert.equal(frequency.view().minutes, 30);
    assert.equal(frequency.cacheMs(), 1_800_000);
  });
});
