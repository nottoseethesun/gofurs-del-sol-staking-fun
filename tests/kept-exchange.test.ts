/**
 * Tests of the exchange of the kept past between the app and a page's
 * browser (`lib/staking/kept-exchange.ts`).
 *
 * - **Taken from a browser.** What the page hands over is checked
 *   against the stored shape, and against the network, the pool, the
 *   wallet and the pool's reward vaults. What fits is given to the
 *   keeper of that past, which takes it where it reaches further than
 *   what the keeper holds. What does not fit is passed over with one
 *   line in the log, and is never an error.
 * - **Given to a browser.** The stored shape of what the keepers hold.
 * - **Neither** where the settings have browsers keep nothing. So where
 *   several people use one copy of the app, no one's browser can tell
 *   the others a false past.
 *
 * The keepers of the pasts are stand-ins that note what they were
 * handed. The pool is the model one (`helpers/staking-model.ts`), and
 * the pasts are the made-up ones of `helpers/kept-samples.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import { receiptAddress } from "../lib/staking/addresses.ts";
import {
  createKeptExchange,
  type KeptExchange,
} from "../lib/staking/kept-exchange.ts";
import type { WalletKept } from "../lib/staking/kept-past.ts";
import { keptChecker } from "../lib/staking/kept-schema.ts";
import type { PoolSnapshot } from "../lib/staking/pool-reader.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { logInto } from "./helpers/base-log.ts";
import {
  SAMPLE_READ_TEXT,
  sampleOf,
  samplePoolPast,
  sampleWalletKept,
  storedPool,
  storedWallet,
} from "./helpers/kept-samples.ts";
import { fakeHistory, type FakeHistory } from "./helpers/service-fakes.ts";
import { model, modelShape, modelSnapshot } from "./helpers/staking-model.ts";

/** What the log says of a pool's past that is passed over. */
const UNFIT_POOL =
  "[history] what a browser kept of the pool's past does not fit this pool: it is read from the network instead";

/** What the log says of a wallet's past that is passed over. */
const UNFIT_WALLET =
  "[history] what a browser kept of a wallet's past does not fit this pool: it is read from the network instead";

/** One past the keeper of the wallets' pasts was handed. */
interface Offered {
  /** The wallet. */
  readonly wallet: string;
  /** What was handed. */
  readonly kept: WalletKept;
}

/** An exchange over stand-ins, and what a test reads and sets. */
interface Bench {
  /** The exchange under test. */
  readonly exchange: KeptExchange;
  /**
   * Hands over what a browser kept of the model wallet's past, with the
   * pool as the bench was made with it.
   */
  readonly takeWallet: (handed: unknown) => Promise<void>;
  /** The keeper of the pool's past. */
  readonly history: FakeHistory;
  /** What is held of each wallet's past, which a test may set. */
  readonly held: Map<string, WalletKept>;
  /** Every wallet's past the keeper was handed, taken or not. */
  readonly offered: Array<Offered>;
  /** Every line the exchange logged, in order. */
  readonly logs: Array<string>;
}

/**
 * Builds an exchange over stand-ins. The keeper of the wallets' pasts
 * takes a past only for a wallet of which it holds nothing. That stands
 * in for the app's own rule, which has tests of its own
 * (`wallet-pasts-join.test.ts`).
 *
 * @param snapshot - The pool, as last read; the model pool when omitted.
 * @param isKept - Whether browsers keep anything.
 * @returns The exchange, and what a test reads and sets.
 */
function bench(snapshot: PoolSnapshot = modelSnapshot(), isKept = true): Bench {
  const history = fakeHistory();
  const held = new Map<string, WalletKept>();
  const offered: Array<Offered> = [];
  const logs: Array<string> = [];
  const exchange = createKeptExchange({
    checker: keptChecker(),
    isKept,
    of: sampleOf(),
    stakePool: model().stakePool,
    history: history.history,
    walletPasts: {
      seed: (wallet, kept) => {
        offered.push({ wallet, kept });
        if (held.has(wallet)) {
          return false;
        }
        held.set(wallet, kept);
        return true;
      },
      kept: (wallet) => held.get(wallet) ?? null,
    },
    log: logInto(logs),
  });
  return {
    exchange,
    takeWallet: async (handed) =>
      exchange.takeWallet(model().wallet, handed, snapshot),
    history,
    held,
    offered,
    logs,
  };
}

/**
 * What the log says of a past that was taken.
 *
 * @param whose - Whose past, as the line names it.
 * @returns The line, with the samples' read time.
 */
function tookLine(whose: string): string {
  return `[history] ${whose} is taken as a browser kept it, read ${SAMPLE_READ_TEXT}: only what is newer is read`;
}

describe("the pool's past, handed over", () => {
  test("one that fits is given to the keeper of the pool's past as the app holds it, and the log says as of when it was read", () => {
    const at = bench();
    at.exchange.takePool(storedPool());
    assert.deepEqual(at.history.seeded, [samplePoolPast()]);
    assert.deepEqual(at.logs, [tookLine("the pool's past")]);
  });

  test("one the keeper does not take, having read the pool's past itself, is passed over without a word", () => {
    const at = bench();
    at.history.takes = false;
    at.exchange.takePool(storedPool());
    assert.deepEqual(at.history.seeded, [samplePoolPast()]);
    assert.deepEqual(at.logs, []);
  });

  test("one that does not fit is passed over, never refused, and the log says so once however often it is handed", () => {
    const at = bench();
    const unfit: ReadonlyArray<unknown> = [
      { stray: 1 },
      { ...storedPool(), counts: [3, -1] },
      { ...storedPool(), edge: { slot: 2_600, signatures: [] } },
      { ...storedPool(), genesis: dummyAddress(61) },
      { ...storedPool(), stakePool: dummyAddress(62) },
    ];
    for (const pool of unfit) {
      at.exchange.takePool(pool);
    }
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.logs, [UNFIT_POOL]);
  });

  test("none is no trouble", () => {
    const at = bench();
    at.exchange.takePool(null);
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.logs, []);
  });
});

describe("a wallet's past, handed over", () => {
  test("one that fits is given to the keeper of the wallets' pasts, and the log says as of when it was read", async () => {
    const at = bench();
    const { wallet } = model();
    await at.takeWallet(storedWallet());
    assert.deepEqual(at.offered, [{ wallet, kept: await sampleWalletKept() }]);
    assert.deepEqual(at.logs, [tookLine(`the past of ${wallet}`)]);
  });

  test("one the keeper does not take is passed over without a word, however often it is handed", async () => {
    const at = bench();
    await at.takeWallet(storedWallet());
    await at.takeWallet(storedWallet());
    assert.equal(at.offered.length, 2);
    assert.equal(at.logs.length, 1);
  });

  test("one that does not fit is passed over, never refused, and the log says so once however often it is handed", async () => {
    const at = bench();
    const { tokenRewards, solRewards } = model();
    const [zero, two] = storedWallet().numbers;
    const unfit: ReadonlyArray<unknown> = [
      { numbers: "none" },
      { ...storedWallet(), at: -1 },
      { ...storedWallet(), genesis: dummyAddress(61) },
      { ...storedWallet(), stakePool: dummyAddress(62) },
      { ...storedWallet(), wallet: dummyAddress(64) },
      { ...storedWallet(), rewardVaults: [solRewards, tokenRewards] },
      { ...storedWallet(), numbers: [two, zero] },
    ];
    for (const walletPast of unfit) {
      await at.takeWallet(walletPast);
    }
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, [UNFIT_WALLET]);
  });

  test("one counted by other reward vaults than the pool names now is passed over", async () => {
    const { tokenRewards, token } = model();
    const shape = modelShape({
      rewards: [{ index: 0, vault: tokenRewards, token }],
    });
    const at = bench(modelSnapshot({ shape }));
    await at.takeWallet(storedWallet());
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, [UNFIT_WALLET]);
  });

  test("each receipt's address is worked out under the program the pool's read names", async () => {
    const { wallet, stakePool } = model();
    const program = dummyAddress(63);
    const at = bench(modelSnapshot({ shape: modelShape({ program }) }));
    await at.takeWallet(storedWallet());
    const receipts = at.offered[0]?.kept.numbers.map(
      (number): Address | null => number?.stakes[0]?.receipt ?? null,
    );
    assert.deepEqual(receipts, [
      await receiptAddress(program, wallet, stakePool, 0),
      null,
      await receiptAddress(program, wallet, stakePool, 2),
    ]);
  });

  test("none is no trouble", async () => {
    const at = bench();
    await at.takeWallet(null);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });
});

describe("what is worth keeping, given out", () => {
  test("is the stored shape of the pool's past, and of the named wallet's", async () => {
    const at = bench();
    const { wallet } = model();
    at.history.kept = samplePoolPast();
    at.held.set(wallet, await sampleWalletKept());
    assert.deepEqual(at.exchange.give(wallet), {
      pool: storedPool(),
      wallet: storedWallet(),
    });
  });

  test("is nothing for the pool's past while it is not read whole, and nothing for a wallet of which nothing is held", async () => {
    const at = bench();
    const { wallet } = model();
    assert.deepEqual(at.exchange.give(wallet), { pool: null, wallet: null });
    at.held.set(dummyAddress(64), await sampleWalletKept());
    assert.deepEqual(at.exchange.give(wallet), { pool: null, wallet: null });
  });

  test("is the pool's past alone when no wallet is named", async () => {
    const at = bench();
    at.history.kept = samplePoolPast();
    at.held.set(model().wallet, await sampleWalletKept());
    assert.deepEqual(at.exchange.give(null), {
      pool: storedPool(),
      wallet: null,
    });
  });

  test("is nothing for a wallet whose past has nothing final", async () => {
    const at = bench();
    const { wallet } = model();
    at.held.set(wallet, { ...(await sampleWalletKept()), numbers: [] });
    assert.deepEqual(at.exchange.give(wallet), { pool: null, wallet: null });
  });

  test("what one exchange gives out, another takes as it was held", async () => {
    const giver = bench();
    const { wallet } = model();
    giver.history.kept = samplePoolPast();
    giver.held.set(wallet, await sampleWalletKept());
    /*- On its way it is a text, as in a request and in a browser. */
    const given = JSON.parse(
      JSON.stringify(giver.exchange.give(wallet)),
    ) as ReturnType<KeptExchange["give"]>;
    const taker = bench();
    taker.exchange.takePool(given.pool);
    await taker.takeWallet(given.wallet);
    assert.deepEqual(taker.history.seeded, [samplePoolPast()]);
    assert.deepEqual(taker.held.get(wallet), await sampleWalletKept());
  });
});

describe("an app whose browsers keep nothing", () => {
  test("takes neither past from one, without a word", async () => {
    const at = bench(modelSnapshot(), false);
    at.exchange.takePool(storedPool());
    await at.takeWallet(storedWallet());
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });

  test("gives neither to one", async () => {
    const at = bench(modelSnapshot(), false);
    const { wallet } = model();
    at.history.kept = samplePoolPast();
    at.held.set(wallet, await sampleWalletKept());
    assert.deepEqual(at.exchange.give(wallet), { pool: null, wallet: null });
  });
});
