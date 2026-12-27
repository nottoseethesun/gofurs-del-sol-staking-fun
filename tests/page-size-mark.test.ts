/**
 * Tests of how the page tells the symbol of a Sea Creature size from its
 * name (`app/staking/ui/size-mark.ts`). The server sends a size as one
 * text, and the page writes the symbol larger than the name.
 *
 * Putting a size in the page needs a browser, and is not tested here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MISSING, sizeText } from "../app/staking/ui/format.ts";
import { sizeMark, sizeParts } from "../app/staking/ui/size-mark.ts";

describe("sizeParts", () => {
  test("tells a size's symbol from its name, without the space between them", () => {
    assert.deepEqual(sizeParts("🦈 Super Shark"), {
      symbol: "🦈",
      name: "Super Shark",
    });
    assert.deepEqual(sizeParts("🔱 Prosperous Poseidon"), {
      symbol: "🔱",
      name: "Prosperous Poseidon",
    });
  });

  test("keeps a symbol of more than one character whole", () => {
    assert.deepEqual(sizeParts("⚔️ Sailfish"), {
      symbol: "⚔️",
      name: "Sailfish",
    });
  });

  test("leaves a text without a symbol as it is", () => {
    for (const text of ["Super Shark", "7 Seas", "🦈", MISSING, ""]) {
      assert.deepEqual(sizeParts(text), { symbol: "", name: text }, text);
    }
  });
});

describe("sizeMark", () => {
  test("writes the sign of a missing size as it is", () => {
    assert.equal(sizeMark(sizeText(null)), MISSING);
  });
});
