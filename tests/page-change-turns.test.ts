/**
 * Tests of whose turn it is among the changes of the history providers
 * that a person asks for (`app/staking/ui/change-turns.ts`): one change
 * at a time, a move that a newer one replaces, and the one change that
 * waits for a move. `spec/settings.pml` checks the same rules in every
 * order of events.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createChangeTurns,
  type Turning,
} from "../app/staking/ui/change-turns.ts";

/** A change with a name, so that a test can tell it from others. */
interface Named extends Turning {
  readonly name: string;
}

/**
 * Makes a move of a row.
 *
 * @param name - Its name.
 * @returns The change.
 */
function move(name: string): Named {
  return { name, isMove: true };
}

/**
 * Makes any other change, which the server may check for seconds.
 *
 * @param name - Its name.
 * @returns The change.
 */
function check(name: string): Named {
  return { name, isMove: false };
}

describe("the turns of a list's changes", () => {
  test("a change asked for while there is none begins at once", () => {
    for (const change of [move("one"), check("one")]) {
      const turns = createChangeTurns<Named>();
      assert.equal(turns.underWay(), null);
      assert.equal(turns.areOver(), false);
      assert.equal(turns.take(change), "now");
      assert.equal(turns.underWay(), change);
    }
  });

  test("nothing can be asked for while a change is checked", () => {
    const turns = createChangeTurns<Named>();
    turns.take(check("one"));
    assert.equal(turns.areOver(), true);
    assert.equal(turns.take(check("two")), "never");
    assert.equal(turns.take(move("two")), "never");
    assert.equal(turns.underWay()?.name, "one");
    assert.equal(turns.end(), null);
    assert.equal(turns.areOver(), false);
    assert.equal(turns.take(check("two")), "now");
  });

  test("a newer move takes the place of the one under way, however many there are", () => {
    const turns = createChangeTurns<Named>();
    for (const name of ["one", "two", "three"]) {
      assert.equal(turns.take(move(name)), "now");
      assert.equal(turns.areOver(), false);
      assert.equal(turns.underWay()?.name, name);
    }
    assert.equal(turns.end(), null);
    assert.equal(turns.underWay(), null);
  });

  test("another change waits for the move under way, and is under way as that one ends", () => {
    const turns = createChangeTurns<Named>();
    turns.take(move("one"));
    assert.equal(turns.take(check("two")), "later");
    assert.equal(turns.underWay()?.name, "one");
    assert.equal(turns.end()?.name, "two");
    assert.equal(turns.underWay()?.name, "two");
    assert.equal(turns.areOver(), true);
    assert.equal(turns.end(), null);
    assert.equal(turns.areOver(), false);
  });

  test("while a change waits nothing else can be asked for, so none is dropped", () => {
    const turns = createChangeTurns<Named>();
    turns.take(move("one"));
    turns.take(check("two"));
    assert.equal(turns.areOver(), true);
    assert.equal(turns.take(check("three")), "never");
    assert.equal(turns.take(move("three")), "never");
    assert.equal(turns.underWay()?.name, "one");
    assert.equal(turns.end()?.name, "two");
  });
});
