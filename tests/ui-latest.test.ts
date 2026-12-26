/**
 * Tests of reads where only the latest ask counts (`lib/ui/latest.ts`).
 *
 * A page asks its server again whenever what it shows may have
 * changed, and the answers can come back in any order. The rule,
 * which `spec/pages.pml` checks as `latestDrawn`, is that a read draws
 * only when it is the last one asked for. So what the page shows is
 * always the answer to its latest ask, and never an older answer over
 * a newer one. An older read's failure is dropped like its answer,
 * and the older request is ended. The page's log tells of each failure
 * that counts, whatever the page shows of it.
 *
 * Every read here waits until the test answers it by hand. The tests
 * answer in the orders that would break a read that drew whatever
 * arrived, and one test goes through every order in which three reads
 * can be asked for and answered. No timer is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { ApiError, isAbort } from "../lib/ui/api.ts";
import { latest, type Latest } from "../lib/ui/latest.ts";
import { pageLogged, troubleIn, type PageLine } from "./helpers/page-log.ts";

/** What the page logged in the test under way. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/** A read under way, which the test answers by hand. */
interface Held {
  /** What was asked for. */
  readonly args: string;
  /** The signal that ends the read when a newer ask replaces it. */
  readonly signal: AbortSignal;
  /** Makes the answer arrive. */
  readonly answer: (value: string) => void;
  /** Makes the read fail. */
  readonly fail: (error: unknown) => void;
}

/** A latest-wins read, with all that it was asked, drew and showed. */
interface Bench {
  /** The read. */
  readonly read: Latest<string>;
  /** Each read under way or done, in the order they were asked for. */
  readonly loads: ReadonlyArray<Held>;
  /** Each answer drawn, with what it was asked for. */
  readonly drawn: ReadonlyArray<readonly [string, string]>;
  /** Each failure shown, with what it was asked for. */
  readonly failed: ReadonlyArray<readonly [unknown, string]>;
}

/**
 * Builds a latest-wins read whose every load waits for the test.
 *
 * @returns The read, and what it does.
 */
function bench(): Bench {
  const loads: Array<Held> = [];
  const drawn: Array<readonly [string, string]> = [];
  const failed: Array<readonly [unknown, string]> = [];
  const read = latest<string, string>({
    tag: "stats",
    what: "the pool's figures",
    load: (args, signal) =>
      new Promise<string>((resolve, reject) => {
        loads.push({ args, signal, answer: resolve, fail: reject });
      }),
    draw: (value, args) => {
      drawn.push([value, args]);
    },
    fail: (error, args) => {
      failed.push([error, args]);
    },
  });
  return { read, loads, drawn, failed };
}

/**
 * Finds one of a bench's reads.
 *
 * @param made - The bench.
 * @param number - Which read, from 1 in the order they were asked for.
 * @returns The read.
 */
function held(made: Bench, number: number): Held {
  const load = made.loads[number - 1];
  assert.ok(load, `read ${number} was never asked for`);
  return load;
}

/**
 * Lists every order in which some reads can be asked for and answered.
 *
 * @param reads - How many reads there are.
 * @returns Each order, as the reads' places in a list. A read's first
 *   mention asks for it, and its second is its answer arriving.
 */
function everyOrder(reads: number): Array<ReadonlyArray<number>> {
  const orders: Array<ReadonlyArray<number>> = [];
  const extend = (
    order: ReadonlyArray<number>,
    left: ReadonlyArray<number>,
  ): void => {
    if (left.every((mentions) => mentions === 0)) {
      orders.push(order);
      return;
    }
    left.forEach((mentions, read) => {
      if (mentions > 0) {
        extend(
          [...order, read],
          left.map((other, at) => (at === read ? other - 1 : other)),
        );
      }
    });
  };
  extend(
    [],
    Array.from({ length: reads }, () => 2),
  );
  return orders;
}

describe("latest: one ask", () => {
  test("draws the answer, with what was asked for", async () => {
    const made = bench();
    const asked = made.read.ask("the pool");
    assert.deepEqual(made.drawn, [], "nothing is drawn before the answer");
    held(made, 1).answer("figures");
    await asked;
    assert.deepEqual(made.drawn, [["figures", "the pool"]]);
    assert.deepEqual(made.failed, []);
  });

  test("hands the load what was asked for, and a signal that is not yet ended", () => {
    const made = bench();
    void made.read.ask("the pool");
    assert.equal(held(made, 1).args, "the pool");
    assert.equal(held(made, 1).signal.aborted, false);
  });

  test("shows a failure, with what was asked for, and draws nothing", async () => {
    const made = bench();
    const failure = new Error("the app is not answering");
    const asked = made.read.ask("the pool");
    held(made, 1).fail(failure);
    await asked;
    assert.deepEqual(made.failed, [[failure, "the pool"]]);
    assert.deepEqual(made.drawn, []);
  });

  test("shows the failure of a load that throws at once, and does not throw itself", async () => {
    const failure = new Error("no request could be made");
    const failed: Array<unknown> = [];
    const read = latest<string, string>({
      tag: "stats",
      what: "the pool's figures",
      load: () => {
        throw failure;
      },
      draw: () => {
        assert.fail("nothing was read, so nothing is drawn");
      },
      fail: (error) => {
        failed.push(error);
      },
    });
    await read.ask("the pool");
    assert.deepEqual(failed, [failure]);
  });
});

describe("latest: answers that cross", () => {
  test("drops an older answer that arrives after the newer one was drawn", async () => {
    const made = bench();
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 2).answer("new");
    await second;
    held(made, 1).answer("old");
    await first;
    assert.deepEqual(made.drawn, [["new", "second"]]);
  });

  test("drops an older answer that arrives while the newer one is still on its way", async () => {
    const made = bench();
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 1).answer("old");
    await first;
    assert.deepEqual(made.drawn, [], "the older answer is not drawn meanwhile");
    held(made, 2).answer("new");
    await second;
    assert.deepEqual(made.drawn, [["new", "second"]]);
  });

  test("draws each answer in turn when no ask overtakes another", async () => {
    const made = bench();
    const first = made.read.ask("first");
    held(made, 1).answer("one");
    await first;
    const second = made.read.ask("second");
    held(made, 2).answer("two");
    await second;
    assert.deepEqual(made.drawn, [
      ["one", "first"],
      ["two", "second"],
    ]);
  });

  test("draws only the last of three, whichever way their answers arrive", async () => {
    for (const arrival of [
      [1, 2, 3],
      [1, 3, 2],
      [2, 1, 3],
      [2, 3, 1],
      [3, 1, 2],
      [3, 2, 1],
    ]) {
      const made = bench();
      const asks = ["a", "b", "c"].map((args) => made.read.ask(args));
      for (const number of arrival) {
        held(made, number).answer(`answer ${number}`);
        await asks[number - 1];
      }
      assert.deepEqual(made.drawn, [["answer 3", "c"]], arrival.join(", "));
      assert.deepEqual(made.failed, []);
    }
  });

  test("in every order of three reads, a read draws only while it is the last asked for", async () => {
    const orders = everyOrder(3);
    assert.equal(orders.length, 90, "6! / (2! * 2! * 2!) orders");
    for (const order of orders) {
      const made = bench();
      const asks = new Map<number, { number: number; done: Promise<void> }>();
      for (const read of order) {
        const ask = asks.get(read);
        if (ask === undefined) {
          const number = asks.size + 1;
          asks.set(read, { number, done: made.read.ask(String(number)) });
          continue;
        }
        const before = made.drawn.length;
        held(made, ask.number).answer(`answer ${ask.number}`);
        await ask.done;
        assert.equal(
          made.drawn.length > before,
          ask.number === asks.size,
          `order ${order.join("")}: read ${ask.number} of ${asks.size} asked`,
        );
      }
      const numbers = made.drawn.map(([, args]) => Number(args));
      assert.deepEqual(
        numbers,
        numbers.toSorted((a, b) => a - b),
        `order ${order.join("")}: an older answer was drawn over a newer`,
      );
      assert.deepEqual(made.drawn.at(-1), ["answer 3", "3"], order.join(""));
      assert.deepEqual(made.failed, []);
    }
  });
});

describe("latest: failures that cross", () => {
  test("drops the failure of an older ask while a newer one is on its way", async () => {
    const made = bench();
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 1).fail(new Error("the older read failed"));
    await first;
    assert.deepEqual(made.failed, []);
    held(made, 2).answer("new");
    await second;
    assert.deepEqual(made.drawn, [["new", "second"]]);
    assert.deepEqual(made.failed, []);
  });

  test("drops the failure of an older ask that arrives after the newer answer was drawn", async () => {
    const made = bench();
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 2).answer("new");
    await second;
    held(made, 1).fail(new Error("the older read failed"));
    await first;
    assert.deepEqual(made.drawn, [["new", "second"]]);
    assert.deepEqual(made.failed, []);
  });

  test("shows the failure of the latest ask, and not an older answer in its place", async () => {
    const made = bench();
    const failure = new Error("the newer read failed");
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 2).fail(failure);
    await second;
    held(made, 1).answer("old");
    await first;
    assert.deepEqual(made.failed, [[failure, "second"]]);
    assert.deepEqual(made.drawn, []);
  });
});

describe("latest: the older request", () => {
  test("is ended when a newer ask replaces it, and the newer one is not", () => {
    const made = bench();
    void made.read.ask("first");
    void made.read.ask("second");
    assert.equal(held(made, 1).signal.aborted, true);
    assert.ok(isAbort(held(made, 1).signal.reason));
    assert.equal(held(made, 2).signal.aborted, false);
  });

  test("shows no failure when the ended request says that it was ended", async () => {
    const made = bench();
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 1).fail(held(made, 1).signal.reason);
    await first;
    held(made, 2).answer("new");
    await second;
    assert.deepEqual(made.failed, []);
    assert.deepEqual(made.drawn, [["new", "second"]]);
  });

  test("is left alone while it is the latest: an answer does not end its signal", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    held(made, 1).answer("one");
    await asked;
    assert.equal(held(made, 1).signal.aborted, false);
  });

  test("never shows an ended read as a failure", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    held(made, 1).fail(new DOMException("The read was ended.", "AbortError"));
    await asked;
    assert.deepEqual(made.failed, []);
    assert.deepEqual(made.drawn, []);
  });
});

describe("latest: cancel", () => {
  test("drops the answer that is on its way, and ends its request", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    made.read.cancel();
    assert.equal(held(made, 1).signal.aborted, true);
    held(made, 1).answer("late");
    await asked;
    assert.deepEqual(made.drawn, []);
    assert.deepEqual(made.failed, []);
  });

  test("drops a failure that is on its way", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    made.read.cancel();
    held(made, 1).fail(new Error("the read failed"));
    await asked;
    assert.deepEqual(made.failed, []);
  });

  test("leaves the read ready for the next ask", async () => {
    const made = bench();
    const first = made.read.ask("first");
    made.read.cancel();
    const second = made.read.ask("second");
    held(made, 1).answer("late");
    await first;
    held(made, 2).answer("new");
    await second;
    assert.deepEqual(made.drawn, [["new", "second"]]);
    assert.equal(held(made, 2).signal.aborted, false);
  });

  test("does nothing when no ask is under way, before the first ask or after an answer", async () => {
    const made = bench();
    made.read.cancel();
    const asked = made.read.ask("first");
    held(made, 1).answer("one");
    await asked;
    made.read.cancel();
    made.read.cancel();
    assert.deepEqual(made.drawn, [["one", "first"]]);
    assert.deepEqual(made.failed, []);
    assert.equal(made.read.waiting(), false);
  });
});

describe("latest: waiting", () => {
  test("is false before anything is asked", () => {
    assert.equal(bench().read.waiting(), false);
  });

  test("is true from an ask until its answer is drawn", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    assert.equal(made.read.waiting(), true);
    held(made, 1).answer("one");
    await asked;
    assert.equal(made.read.waiting(), false);
  });

  test("is true until the latest ask's failure is shown", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    held(made, 1).fail(new Error("the read failed"));
    assert.equal(made.read.waiting(), true);
    await asked;
    assert.equal(made.read.waiting(), false);
  });

  test("stays true when an older answer is dropped, until the latest arrives", async () => {
    const made = bench();
    const first = made.read.ask("first");
    const second = made.read.ask("second");
    held(made, 1).answer("old");
    await first;
    assert.equal(made.read.waiting(), true);
    held(made, 2).answer("new");
    await second;
    assert.equal(made.read.waiting(), false);
  });

  test("is false once the answer on its way is canceled, and true again at the next ask", () => {
    const made = bench();
    void made.read.ask("first");
    made.read.cancel();
    assert.equal(made.read.waiting(), false);
    void made.read.ask("second");
    assert.equal(made.read.waiting(), true);
  });
});

describe("latest: what the page logs of it", () => {
  test("is each ask, as a small step, and nothing of trouble when it is answered", async () => {
    const made = bench();
    const asked = made.read.ask("the pool");
    held(made, 1).answer("figures");
    await asked;
    assert.deepEqual(
      lines.map(({ level, line }) => [level, line]),
      [["debug", "[stats] ask 1 for the pool's figures"]],
    );
  });

  test("is why the latest ask failed, as a warning, when the app refused it", async () => {
    const made = bench();
    const asked = made.read.ask("the pool");
    held(made, 1).fail(new ApiError("The network is slow to answer.", 503));
    await asked;
    assert.deepEqual(troubleIn(lines), [
      "[stats] WARN could not get the pool's figures: The network is slow " +
        "to answer.",
    ]);
  });

  test("is an error with its stack, when a good answer could not be drawn", async () => {
    const failed: Array<unknown> = [];
    const fault = new TypeError("no such field");
    const read = latest<string, string>({
      tag: "stats",
      what: "the pool's figures",
      load: () => Promise.resolve("figures"),
      draw: () => {
        throw fault;
      },
      fail: (error) => {
        failed.push(error);
      },
    });
    await read.ask("the pool");
    assert.deepEqual(failed, [fault]);
    assert.deepEqual(troubleIn(lines), [
      "[stats] ERROR could not get the pool's figures: no such field",
    ]);
    assert.ok(lines.at(-1)?.line.includes("    TypeError: no such field"));
  });

  test("is that an older ask was dropped, whether it was answered or failed, as a small step", async () => {
    const made = bench();
    const asks = ["a", "b", "c"].map((args) => made.read.ask(args));
    held(made, 1).answer("old");
    held(made, 2).fail(new Error("the older read failed"));
    held(made, 3).answer("new");
    await Promise.all(asks);
    assert.deepEqual(troubleIn(lines), []);
    assert.deepEqual(
      lines.map(({ line }) => line).filter((line) => line.includes("dropped")),
      [1, 2].map(
        (number) =>
          `[stats] dropped the answer to ask ${number} for the pool's ` +
          "figures, which is no longer the latest",
      ),
    );
  });

  test("is no trouble when the page ended the read itself", async () => {
    const made = bench();
    const asked = made.read.ask("first");
    held(made, 1).fail(new DOMException("The read was ended.", "AbortError"));
    await asked;
    assert.deepEqual(troubleIn(lines), []);
  });
});
