/**
 * Tests of the few most recently used of many kept things
 * (`lib/recent.ts`: `recentOf`).
 *
 * A thing is made once for its key and kept. Each use marks it as the
 * most recently used. Once more are kept than the limit allows, the
 * one used longest ago is let go.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { recentOf } from "../lib/recent.ts";

/** A kept thing: it says under which key it was made. */
interface Thing {
  /** The key it was made for. */
  readonly key: string;
}

/** The kept things of a test, and how often one was made. */
interface Kept {
  /** The kept things, the most recently used last. */
  readonly all: Map<string, Thing>;
  /** The key of each thing made, in order. */
  readonly made: Array<string>;
  /** Finds or makes the thing of a key, with a limit of `most`. */
  readonly use: (key: string, most: number) => Thing;
}

/**
 * Makes an empty set of kept things.
 *
 * @returns The things, and a way to use one.
 */
function kept(): Kept {
  const all = new Map<string, Thing>();
  const made: Array<string> = [];
  return {
    all,
    made,
    use: (key, most) =>
      recentOf(
        all,
        key,
        () => {
          made.push(key);
          return { key };
        },
        most,
      ),
  };
}

describe("recentOf", () => {
  test("a thing is made once for its key, and is the kept one from then on", () => {
    const { use, made } = kept();
    const first = use("a", 3);
    assert.deepEqual(first, { key: "a" });
    assert.equal(use("a", 3), first);
    assert.equal(use("a", 3), first);
    assert.deepEqual(made, ["a"]);
  });

  test("each key has a thing of its own", () => {
    const { use, made } = kept();
    assert.notEqual(use("a", 3), use("b", 3));
    assert.deepEqual(made, ["a", "b"]);
  });

  test("a thing just made is the most recently used", () => {
    const { use, all } = kept();
    use("a", 3);
    use("b", 3);
    use("c", 3);
    assert.deepEqual([...all.keys()], ["a", "b", "c"]);
  });

  test("a thing found is marked as the most recently used", () => {
    const { use, all } = kept();
    use("a", 3);
    use("b", 3);
    use("c", 3);
    use("a", 3);
    assert.deepEqual([...all.keys()], ["b", "c", "a"]);
  });

  test("nothing is let go while no more are kept than the limit allows", () => {
    const { use, all } = kept();
    use("a", 2);
    use("b", 2);
    assert.deepEqual([...all.keys()], ["a", "b"]);
  });

  test("the one used longest ago is let go once more are kept than the limit allows", () => {
    const { use, all, made } = kept();
    use("a", 2);
    use("b", 2);
    use("c", 2);
    assert.deepEqual([...all.keys()], ["b", "c"]);
    /*- What was let go is made again when it is next asked for. */
    assert.deepEqual(use("a", 2), { key: "a" });
    assert.deepEqual(made, ["a", "b", "c", "a"]);
    assert.deepEqual([...all.keys()], ["c", "a"]);
  });

  test("a use saves a thing from being the one let go", () => {
    const { use, all } = kept();
    const first = use("a", 2);
    use("b", 2);
    use("a", 2);
    use("c", 2);
    assert.deepEqual([...all.keys()], ["a", "c"]);
    assert.equal(all.get("a"), first);
  });

  test("with a limit of one, each new thing takes the place of the last", () => {
    const { use, all } = kept();
    use("a", 1);
    use("b", 1);
    assert.deepEqual([...all.keys()], ["b"]);
  });

  test("a kept thing is found whatever its value, with none made in its place", () => {
    const all = new Map<string, number>();
    let made = 0;
    const zero = (): number => {
      made += 1;
      return 0;
    };
    assert.equal(recentOf(all, "nothing staked", zero, 3), 0);
    assert.equal(recentOf(all, "nothing staked", zero, 3), 0);
    assert.equal(made, 1);
  });
});
