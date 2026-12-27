/**
 * Tests of how the app keeps and ages what the price services answer
 * (`lib/prices/usd-prices.ts`: `createUsdPrices`).
 *
 * Every service here is a stand-in, and the clock is the test's own:
 * no test asks a price service for anything.
 *
 * The rules are those of `docs/engineering.md`, "The Price Read". No
 * read of the prices waits for a price: it answers at once with what
 * is kept, and starts a round of asking in the background when that is
 * old. A source that fails is said once in the log, and the next
 * source is asked. A token that no source prices keeps the price it
 * had, with the time it is from. A token never priced has none.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createUsdPrices,
  type PriceSource,
  type UsdPrice,
  type UsdPrices,
} from "../lib/prices/usd-prices.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { gate } from "./helpers/base-held-reads.ts";
import { logInto, noLog } from "./helpers/base-log.ts";
import {
  CLOCK_START,
  fakeClock,
  type FakeClock,
} from "./helpers/fake-clock.ts";

/** A minute, in milliseconds. */
const MINUTE = 60_000;

/** An hour, in milliseconds. */
const HOUR = 60 * MINUTE;

/** How old a price may be in these tests: not the shipped time. */
const CACHE_MS = 90_000;

/** The token priced. */
const MINT = dummyAddress(60);

/** The token priced, as the log names it. */
const NAMED = `GOFURS (${MINT})`;

/** A second token priced. */
const OTHER = dummyAddress(61);

/** A stand-in for a price service. */
interface FakeSource {
  /** The source the keeper is given. */
  readonly source: PriceSource;
  /** Every token it was asked to price, in order. */
  readonly asked: Array<string>;
}

/**
 * Makes a price service that answers as a test says.
 *
 * @param name - The service's name.
 * @param answer - What it answers for a token: a price in US dollars,
 *   `null` for none, or a failure thrown.
 * @returns The source, and what it was asked.
 */
function fakeSource(
  name: string,
  answer: (mint: string) => Promise<number | null>,
): FakeSource {
  const asked: Array<string> = [];
  return {
    asked,
    source: {
      name,
      price: async (mint) => {
        asked.push(mint);
        const usd = await answer(mint);
        return usd === null
          ? null
          : { usd, at: CLOCK_START - MINUTE, source: name };
      },
    },
  };
}

/** A keeper of prices over stand-in services, on a clock a test moves. */
interface Keeper {
  /** The keeper under test. */
  readonly prices: UsdPrices;
  /** The clock it reads. */
  readonly clock: FakeClock;
  /** Every line it logged, in order. */
  readonly logs: Array<string>;
  /** Those of them that tell of trouble. */
  readonly trouble: Array<string>;
  /** Reads the prices, then waits for the round that started, if any. */
  readonly read: () => Promise<Readonly<Record<string, UsdPrice>>>;
}

/**
 * Makes a keeper of prices.
 *
 * @param sources - The services, in the order they are asked.
 * @param mints - The tokens to price.
 * @returns The keeper, its clock and its log.
 */
function keeper(
  sources: ReadonlyArray<FakeSource>,
  mints: ReadonlyArray<string> = [MINT],
): Keeper {
  const clock = fakeClock();
  const logs: Array<string> = [];
  const trouble: Array<string> = [];
  const prices = createUsdPrices({
    mints,
    sources: sources.map(({ source }) => source),
    symbolOf: (mint) => (mint === MINT ? "GOFURS" : "another"),
    log: logInto(logs, trouble),
    now: clock.clock.now,
  });
  return {
    prices,
    clock,
    logs,
    trouble,
    read: async () => {
      const known = prices.known(CACHE_MS);
      await prices.settled();
      return known;
    },
  };
}

/**
 * A price as a stand-in service gives it.
 *
 * @param usd - The price, in US dollars.
 * @param source - The service's name.
 * @returns The price.
 */
function priced(usd: number, source: string): UsdPrice {
  return { usd, at: CLOCK_START - MINUTE, source };
}

describe("createUsdPrices: what is known", () => {
  test("nothing is asked until the prices are first read, and that read does not wait", async () => {
    const service = fakeSource("A price service", async (mint) =>
      mint === MINT ? 0.0125 : 140.5,
    );
    const { prices } = keeper([service], [MINT, OTHER]);
    await prices.settled();
    assert.deepEqual(service.asked, []);
    assert.deepEqual(prices.known(CACHE_MS), {});
    await prices.settled();
    assert.deepEqual(service.asked, [MINT, OTHER]);
    assert.deepEqual(prices.known(CACHE_MS), {
      [MINT]: priced(0.0125, "A price service"),
      [OTHER]: priced(140.5, "A price service"),
    });
  });

  test("a price is kept for the configured time, then asked for again", async () => {
    let usd = 0.01;
    const service = fakeSource("A price service", async () => usd);
    const { prices, clock, read } = keeper([service]);
    await read();
    usd = 0.02;
    await clock.advance(CACHE_MS - 1);
    await read();
    assert.deepEqual(service.asked, [MINT]);
    assert.equal(prices.known(CACHE_MS)[MINT]?.usd, 0.01);
    await clock.advance(2);
    /*- The read that finds the price old answers with it all the
        same, and starts the asking. */
    assert.equal(prices.known(CACHE_MS)[MINT]?.usd, 0.01);
    await prices.settled();
    assert.deepEqual(service.asked, [MINT, MINT]);
    assert.equal(prices.known(CACHE_MS)[MINT]?.usd, 0.02);
  });

  test("each reader says how old a price may be, and the shortest time asked with decides", async () => {
    const service = fakeSource("A price service", async () => 0.01);
    const { prices, clock } = keeper([service]);
    prices.known(HOUR);
    await prices.settled();
    await clock.advance(10 * MINUTE);
    prices.known(HOUR);
    await prices.settled();
    assert.equal(service.asked.length, 1, "the price is young enough");
    prices.known(5 * MINUTE);
    await prices.settled();
    assert.equal(service.asked.length, 2, "another reader wants a newer one");
    /*- The round that reader started counts for the first one too. */
    await clock.advance(55 * MINUTE);
    prices.known(HOUR);
    await prices.settled();
    assert.equal(service.asked.length, 2);
    await clock.advance(5 * MINUTE);
    prices.known(HOUR);
    await prices.settled();
    assert.equal(service.asked.length, 3);
  });

  test("while one round of asking is under way, no second one starts", async () => {
    const held = gate();
    const service = fakeSource("A price service", async () => {
      await held.opened;
      return 0.01;
    });
    const { prices, clock } = keeper([service]);
    assert.deepEqual(prices.known(CACHE_MS), {});
    assert.deepEqual(prices.known(CACHE_MS), {});
    await clock.advance(3 * CACHE_MS);
    assert.deepEqual(prices.known(CACHE_MS), {});
    assert.deepEqual(service.asked, [MINT]);
    held.open();
    await prices.settled();
    assert.deepEqual(service.asked, [MINT]);
  });

  test("with no clock of its own, the keeper reads the computer's", async () => {
    const service = fakeSource("A price service", async () => 0.01);
    const prices = createUsdPrices({
      mints: [MINT],
      sources: [service.source],
      symbolOf: () => "GOFURS",
      log: noLog(),
    });
    prices.known(12 * HOUR);
    await prices.settled();
    prices.known(12 * HOUR);
    await prices.settled();
    assert.deepEqual(service.asked, [MINT]);
    assert.equal(prices.known(12 * HOUR)[MINT]?.usd, 0.01);
  });
});

describe("createUsdPrices: sources that give no price", () => {
  test("the first source with a price ends the asking for that token", async () => {
    const first = fakeSource("First service", async () => 0.01);
    const second = fakeSource("Second service", async () => 0.99);
    const { read, prices, trouble } = keeper([first, second]);
    await read();
    assert.deepEqual(prices.known(CACHE_MS), {
      [MINT]: priced(0.01, "First service"),
    });
    assert.deepEqual(second.asked, []);
    assert.deepEqual(trouble, []);
  });

  test("a source that fails falls through to the next, and its failure is said in the log", async () => {
    const first = fakeSource("First service", async () => {
      throw new Error("the service answered 500");
    });
    const second = fakeSource("Second service", async () => 0.02);
    const { read, prices, trouble } = keeper([first, second]);
    await read();
    assert.deepEqual(prices.known(CACHE_MS), {
      [MINT]: priced(0.02, "Second service"),
    });
    assert.deepEqual(trouble, [
      `[prices] First service gave no price for ${NAMED}: the service answered 500`,
    ]);
  });

  test("a source that has no price for a token falls through to the next, and the log says that it has none", async () => {
    const first = fakeSource("First service", async () => null);
    const second = fakeSource("Second service", async () => 0.02);
    const { read, prices, trouble } = keeper([first, second]);
    await read();
    assert.deepEqual(prices.known(CACHE_MS), {
      [MINT]: priced(0.02, "Second service"),
    });
    assert.deepEqual(trouble, [
      `[prices] First service gave no price for ${NAMED}: it knows of no recent trade`,
    ]);
  });

  test("when every source fails, the token has no price: none is made up", async () => {
    const first = fakeSource("First service", async () => {
      throw new Error("the service answered 500");
    });
    const second = fakeSource("Second service", async () => null);
    const { read, prices, trouble } = keeper([first, second]);
    await read();
    assert.deepEqual(prices.known(CACHE_MS), {});
    assert.equal(prices.known(CACHE_MS)[MINT], undefined);
    assert.deepEqual(first.asked, [MINT]);
    assert.deepEqual(second.asked, [MINT]);
    assert.deepEqual(trouble, [
      `[prices] First service gave no price for ${NAMED}: the service answered 500`,
      `[prices] Second service gave no price for ${NAMED}: it knows of no recent trade`,
    ]);
  });

  test("a token with no price does not keep another's from being known", async () => {
    const service = fakeSource("A price service", async (mint) => {
      if (mint === MINT) {
        throw new Error("no pool trades this token");
      }
      return 140.5;
    });
    const { read, prices, trouble } = keeper([service], [MINT, OTHER]);
    await read();
    assert.deepEqual(prices.known(CACHE_MS), {
      [OTHER]: priced(140.5, "A price service"),
    });
    assert.deepEqual(trouble, [
      `[prices] A price service gave no price for ${NAMED}: no pool trades this token`,
    ]);
  });

  test("a token that no source prices any more keeps the price it had, with the time it is from", async () => {
    let up = true;
    const service = fakeSource("A price service", async () => {
      if (!up) {
        throw new Error("the service answered 500");
      }
      return 0.01;
    });
    const { read, prices, clock } = keeper([service]);
    await read();
    up = false;
    await clock.advance(CACHE_MS + 1);
    await read();
    assert.deepEqual(service.asked, [MINT, MINT]);
    assert.deepEqual(prices.known(CACHE_MS), {
      [MINT]: {
        usd: 0.01,
        at: CLOCK_START - MINUTE,
        source: "A price service",
      },
    });
  });

  test("a failure that repeats is said once, and a new failure is said again", async () => {
    let failure = "the service answered 500";
    const service = fakeSource("A price service", async () => {
      throw new Error(failure);
    });
    const { read, clock, trouble } = keeper([service]);
    await read();
    await clock.advance(CACHE_MS + 1);
    await read();
    assert.deepEqual(trouble, [
      `[prices] A price service gave no price for ${NAMED}: the service answered 500`,
    ]);
    failure = "the service gave no answer within 20 seconds";
    await clock.advance(CACHE_MS + 1);
    await read();
    assert.deepEqual(trouble, [
      `[prices] A price service gave no price for ${NAMED}: the service answered 500`,
      `[prices] A price service gave no price for ${NAMED}: the service gave no answer within 20 seconds`,
    ]);
    assert.deepEqual(service.asked, [MINT, MINT, MINT]);
  });

  test("a failure that comes back after a price is said again", async () => {
    let up = false;
    const service = fakeSource("A price service", async () => {
      if (!up) {
        throw new Error("the service answered 500");
      }
      return 0.01;
    });
    const { read, clock, trouble } = keeper([service]);
    await read();
    up = true;
    await clock.advance(CACHE_MS + 1);
    await read();
    assert.equal(trouble.length, 1);
    up = false;
    await clock.advance(CACHE_MS + 1);
    await read();
    assert.deepEqual(trouble, [
      `[prices] A price service gave no price for ${NAMED}: the service answered 500`,
      `[prices] A price service gave no price for ${NAMED}: the service answered 500`,
    ]);
  });

  test("something thrown that is no error is said as it is", async () => {
    const service = fakeSource("A price service", async () =>
      Promise.reject("no answer"),
    );
    const { read, trouble } = keeper([service]);
    await read();
    assert.deepEqual(trouble, [
      `[prices] A price service gave no price for ${NAMED}: no answer`,
    ]);
  });
});

describe("createUsdPrices: stopping", () => {
  test("with no round under way, there is nothing to wait for", async () => {
    const service = fakeSource("A price service", async () => 0.01);
    const { prices } = keeper([service]);
    await prices.settled();
    assert.deepEqual(service.asked, []);
  });

  test("after a stop no round starts, and what is kept is still answered", async () => {
    const service = fakeSource("A price service", async () => 0.01);
    const { read, prices, clock } = keeper([service]);
    await read();
    prices.stop();
    await clock.advance(CACHE_MS + 1);
    assert.deepEqual(await read(), {
      [MINT]: priced(0.01, "A price service"),
    });
    assert.deepEqual(service.asked, [MINT]);
  });

  test("a keeper stopped before its first read asks nothing", async () => {
    const service = fakeSource("A price service", async () => 0.01);
    const { read, prices } = keeper([service]);
    prices.stop();
    assert.deepEqual(await read(), {});
    assert.deepEqual(service.asked, []);
  });

  test("a stop during a round ends it before the next token, and a request it ended is not said in the log", async () => {
    const held = gate();
    const service = fakeSource("A price service", async () => {
      await held.opened;
      throw new Error("The operation was aborted");
    });
    const { prices, logs } = keeper([service], [MINT, OTHER]);
    prices.known(CACHE_MS);
    prices.stop();
    held.open();
    await prices.settled();
    assert.deepEqual(service.asked, [MINT]);
    assert.deepEqual(logs, []);
    assert.deepEqual(prices.known(CACHE_MS), {});
  });
});
