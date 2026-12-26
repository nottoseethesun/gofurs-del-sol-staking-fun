/**
 * Tests of the exchange of the kept past between the app and a page's
 * browser (`lib/staking/kept-exchange.ts`).
 *
 * - **Taken from a browser.** What the page hands over is checked
 *   against the stored shape, and against the network, the pool, the
 *   wallet and the pool's reward vaults. What fits is given to the
 *   keeper of that past, which takes it where it reaches further than
 *   what the keeper holds. What does not fit is passed over with one
 *   line in the log, and is never an error. The answer is the wallet's
 *   stakes over time from what is held, with no read of the wallet's
 *   past.
 * - **Given to a browser.** The stored shape of what the keepers hold.
 * - **Taken from no browser** where the settings have browsers keep
 *   nothing. So where several people use one copy of the app, no one's
 *   browser can tell the others a false past.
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
import type { HandKeptBody } from "../lib/staking/api-paths.ts";
import {
  createKeptExchange,
  type KeptExchange,
} from "../lib/staking/kept-exchange.ts";
import type { WalletKept } from "../lib/staking/kept-past.ts";
import { keptChecker } from "../lib/staking/kept-schema.ts";
import type { PoolSnapshot } from "../lib/staking/pool-reader.ts";
import { walletAddress } from "../lib/staking/service.ts";
import type { HistoryView, KeptTakenView } from "../lib/staking/view-types.ts";
import type { WalletPast } from "../lib/staking/wallet-history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { logInto } from "./helpers/base-log.ts";
import {
  SAMPLE_READ_AT,
  SAMPLE_READ_TEXT,
  handedOver,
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

/** What the service says of text that is no wallet address. */
const NOT_A_WALLET = {
  name: "UserError",
  status: 400,
  message: "That is not a Solana wallet address.",
};

/**
 * Text as long as an address, which the check of a request's body
 * lets through, and which is no address: base58 has no hyphen.
 */
const NO_ADDRESS = "not-a-wallet-but-as-long-as-one-is";

/** One past the keeper of the wallets' pasts was handed. */
interface Offered {
  /** The wallet. */
  readonly wallet: string;
  /** What was handed. */
  readonly kept: WalletKept;
}

/** One telling of a wallet's stakes over time the exchange asked for. */
interface Told {
  /** The pool and the wallet's open stakes it was told from. */
  readonly snapshot: PoolSnapshot;
  /** The wallet. */
  readonly wallet: string;
  /** The past it was told from. */
  readonly past: WalletPast;
  /** When that past was read. */
  readonly readAt: number;
  /** What the exchange was answered. */
  readonly view: HistoryView;
}

/** An exchange over stand-ins, and what a test reads and sets. */
interface Bench {
  /** The exchange under test. */
  readonly exchange: KeptExchange;
  /**
   * Hands over what a browser kept. The pool is read as the bench was
   * made with it, and each such read is noted.
   */
  readonly take: (handed: HandKeptBody) => Promise<KeptTakenView>;
  /** The keeper of the pool's past. */
  readonly history: FakeHistory;
  /** What is held of each wallet's past, which a test may set. */
  readonly held: Map<string, WalletKept>;
  /** Every wallet's past the keeper was handed, taken or not. */
  readonly offered: Array<Offered>;
  /** Each wallet the pool was read with, in order. */
  readonly read: Array<string>;
  /** Each telling of a wallet's stakes over time, in order. */
  readonly told: Array<Told>;
  /** Every line the exchange logged, in order. */
  readonly logs: Array<string>;
}

/**
 * Builds an exchange over stand-ins. The keeper of the wallets' pasts
 * takes a past only for a wallet of which it holds nothing. That stands
 * in for the app's own rule, which has tests of its own
 * (`wallet-pasts-join.test.ts`).
 *
 * @param snapshot - What a read of the pool gives; the model pool when
 *   omitted.
 * @param takes - Whether the exchange takes what a browser hands over.
 * @returns The exchange, and what a test reads and sets.
 */
function bench(snapshot: PoolSnapshot = modelSnapshot(), takes = true): Bench {
  const history = fakeHistory();
  const held = new Map<string, WalletKept>();
  const offered: Array<Offered> = [];
  const read: Array<string> = [];
  const told: Array<Told> = [];
  const logs: Array<string> = [];
  const exchange = createKeptExchange({
    checker: keptChecker(),
    takes,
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
    spansOf: (from, wallet, past, readAt) => {
      const view: HistoryView = {
        wallet,
        chainTime: Number(from.chainTime) * 1_000,
        stakes: [],
        complete: past.complete,
        numbersRead: past.numbersRead,
        readAt,
      };
      told.push({ snapshot: from, wallet, past, readAt, view });
      return view;
    },
    walletAddress,
    log: logInto(logs),
  });
  const take: Bench["take"] = async (handed) =>
    exchange.take(handed, async (wallet) => {
      read.push(wallet);
      return snapshot;
    });
  return { exchange, take, history, held, offered, read, told, logs };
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

/**
 * The sample wallet's past, held under an earlier read time and with
 * the first of its stake numbers alone.
 *
 * @returns What a keeper holds that read the wallet's past itself.
 */
async function ownRead(): Promise<WalletKept> {
  const sample = await sampleWalletKept();
  return {
    ...sample,
    numbers: sample.numbers.slice(0, 1),
    readAt: SAMPLE_READ_AT - 5_000,
  };
}

describe("the pool's past, handed over", () => {
  test("one that fits is given to the keeper of the pool's past as the app holds it, and the log says as of when it was read", async () => {
    const at = bench();
    const answer = await at.take(handedOver({ pool: storedPool() }));
    assert.deepEqual(answer, { history: null });
    assert.deepEqual(at.history.seeded, [samplePoolPast()]);
    assert.deepEqual(at.logs, [tookLine("the pool's past")]);
    assert.deepEqual(at.read, [], "with no wallet named, nothing is read");
  });

  test("one the keeper does not take, having read the pool's past itself, is passed over without a word", async () => {
    const at = bench();
    at.history.takes = false;
    await at.take(handedOver({ pool: storedPool() }));
    assert.deepEqual(at.history.seeded, [samplePoolPast()]);
    assert.deepEqual(at.logs, []);
  });

  test("one that does not fit is passed over, never refused, and the log says so once however often it is handed", async () => {
    const at = bench();
    const unfit: ReadonlyArray<unknown> = [
      { stray: 1 },
      { ...storedPool(), counts: [3, -1] },
      { ...storedPool(), edge: { slot: 2_600, signatures: [] } },
      { ...storedPool(), genesis: dummyAddress(61) },
      { ...storedPool(), stakePool: dummyAddress(62) },
    ];
    for (const pool of unfit) {
      assert.deepEqual(await at.take(handedOver({ pool })), {
        history: null,
      });
    }
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.logs, [UNFIT_POOL]);
  });

  test("one that is left out, or null, is not looked at", async () => {
    const at = bench();
    await at.take(handedOver({}));
    await at.take(handedOver({ pool: null }));
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.logs, []);
  });
});

describe("a wallet's past, handed over", () => {
  test("one that fits is held from then on, and the log says as of when it was read", async () => {
    const at = bench();
    const { wallet } = model();
    await at.take(handedOver({ wallet, walletPast: storedWallet() }));
    assert.deepEqual(at.offered, [{ wallet, kept: await sampleWalletKept() }]);
    assert.deepEqual(at.held.get(wallet), await sampleWalletKept());
    assert.deepEqual(at.logs, [tookLine(`the past of ${wallet}`)]);
    assert.deepEqual(at.read, [wallet]);
  });

  test("the answer is the wallet's stakes over time, told from what is held and the pool as it is now, as of when the past was read", async () => {
    const snapshot = modelSnapshot();
    const at = bench(snapshot);
    const { wallet } = model();
    const answer = await at.take(
      handedOver({ wallet, walletPast: storedWallet() }),
    );
    const held = await sampleWalletKept();
    const [zero, , two] = held.numbers;
    assert.equal(at.told.length, 1);
    const [told] = at.told;
    assert.equal(told?.snapshot, snapshot);
    assert.equal(told?.wallet, wallet);
    assert.equal(told?.readAt, SAMPLE_READ_AT);
    /*- The stakes oldest first, whatever their numbers: the two that
        ended, of numbers 0 and 2, and then the open one of number 0.
        All three numbers count as looked at, and the past as whole. */
    assert.deepEqual(told?.past, {
      stakes: [zero?.stakes[0], two?.stakes[0], zero?.stakes[1]],
      complete: true,
      numbersRead: 3,
      kept: held.numbers,
    });
    assert.equal(answer.history, told?.view);
  });

  test("with nothing held and nothing handed, the answer is no history", async () => {
    const at = bench();
    const answer = await at.take(handedOver({ wallet: model().wallet }));
    assert.deepEqual(answer, { history: null });
    assert.deepEqual(at.told, []);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });

  test("one the keeper does not take leaves the answer to what is held, and nothing is logged", async () => {
    const at = bench();
    const { wallet } = model();
    const own = await ownRead();
    at.held.set(wallet, own);
    const answer = await at.take(
      handedOver({ wallet, walletPast: storedWallet() }),
    );
    assert.equal(at.held.get(wallet), own);
    assert.equal(at.told[0]?.readAt, SAMPLE_READ_AT - 5_000);
    assert.deepEqual(at.told[0]?.past.kept, own.numbers);
    assert.equal(at.told[0]?.past.numbersRead, 1);
    assert.equal(answer.history, at.told[0]?.view);
    assert.deepEqual(at.logs, []);
  });

  test("with a past held and nothing handed, the answer is told from what is held", async () => {
    const at = bench();
    const { wallet } = model();
    at.held.set(wallet, await sampleWalletKept());
    const answer = await at.take(handedOver({ wallet }));
    assert.equal(answer.history?.readAt, SAMPLE_READ_AT);
    assert.equal(answer.history?.numbersRead, 3);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });

  test("one that does not fit is passed over, never refused, and the log says so once however often it is handed", async () => {
    const at = bench();
    const { wallet, tokenRewards, solRewards } = model();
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
      assert.deepEqual(await at.take(handedOver({ wallet, walletPast })), {
        history: null,
      });
    }
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, [UNFIT_WALLET]);
  });

  test("one that does not fit leaves the answer to what is held", async () => {
    const at = bench();
    const { wallet } = model();
    const own = await ownRead();
    at.held.set(wallet, own);
    const answer = await at.take(
      handedOver({ wallet, walletPast: { stray: 1 } }),
    );
    assert.equal(answer.history, at.told[0]?.view);
    assert.equal(answer.history?.readAt, SAMPLE_READ_AT - 5_000);
    assert.equal(at.held.get(wallet), own);
    assert.deepEqual(at.logs, [UNFIT_WALLET]);
  });

  test("one counted by other reward vaults than the pool names now is passed over", async () => {
    const { wallet, tokenRewards, token } = model();
    const shape = modelShape({
      rewards: [{ index: 0, vault: tokenRewards, token }],
    });
    const at = bench(modelSnapshot({ shape }));
    const answer = await at.take(
      handedOver({ wallet, walletPast: storedWallet() }),
    );
    assert.deepEqual(answer, { history: null });
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, [UNFIT_WALLET]);
  });

  test("each receipt's address is worked out under the program the pool's read names", async () => {
    const { wallet, stakePool } = model();
    const program = dummyAddress(63);
    const at = bench(modelSnapshot({ shape: modelShape({ program }) }));
    await at.take(handedOver({ wallet, walletPast: storedWallet() }));
    const receipts = at.offered[0]?.kept.numbers.map(
      (number): Address | null => number?.stakes[0]?.receipt ?? null,
    );
    assert.deepEqual(receipts, [
      await receiptAddress(program, wallet, stakePool, 0),
      null,
      await receiptAddress(program, wallet, stakePool, 2),
    ]);
  });

  test("both pasts handed at once are each taken, and each said once", async () => {
    const at = bench();
    const { wallet } = model();
    const whole = { pool: storedPool(), wallet, walletPast: storedWallet() };
    const first = await at.take(handedOver(whole));
    assert.equal(first.history?.readAt, SAMPLE_READ_AT);
    assert.deepEqual(at.logs, [
      tookLine("the pool's past"),
      tookLine(`the past of ${wallet}`),
    ]);
    /*- The page hands the same over before its next read. The pool's
        keeper is offered it again, and says whether it takes it. The
        wallet's past is held by now, so nothing more is said of it. */
    at.history.takes = false;
    const second = await at.take(handedOver(whole));
    assert.equal(second.history?.readAt, SAMPLE_READ_AT);
    assert.equal(at.logs.length, 2);
  });

  test("parts that are null count as left out", async () => {
    const at = bench();
    const { wallet } = model();
    assert.deepEqual(
      await at.take(handedOver({ pool: null, wallet: null, walletPast: null })),
      { history: null },
    );
    assert.deepEqual(at.read, [], "with no wallet named, nothing is read");
    assert.deepEqual(await at.take(handedOver({ wallet, walletPast: null })), {
      history: null,
    });
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });

  test("a wallet's past with no wallet named is not taken, and is no error", async () => {
    const at = bench();
    assert.deepEqual(
      await at.take(handedOver({ walletPast: storedWallet() })),
      { history: null },
    );
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.read, []);
  });

  test("a wallet that is no address is refused as any request's is, and nothing is read", async () => {
    const at = bench();
    await assert.rejects(
      at.take(handedOver({ wallet: NO_ADDRESS, walletPast: storedWallet() })),
      NOT_A_WALLET,
    );
    assert.deepEqual(at.read, []);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });
});

describe("an app that takes nothing from a browser", () => {
  test("passes over both pasts without a word, and tells the wallet's stakes from what it holds itself", async () => {
    const at = bench(modelSnapshot(), false);
    const { wallet } = model();
    const whole = { pool: storedPool(), wallet, walletPast: storedWallet() };
    assert.deepEqual(await at.take(handedOver(whole)), {
      history: null,
    });
    const own = await ownRead();
    at.held.set(wallet, own);
    const answer = await at.take(handedOver(whole));
    assert.equal(answer.history?.readAt, SAMPLE_READ_AT - 5_000);
    assert.equal(at.held.get(wallet), own);
    assert.deepEqual(at.history.seeded, []);
    assert.deepEqual(at.offered, []);
    assert.deepEqual(at.logs, []);
  });

  test("still refuses a wallet that is no address", async () => {
    const at = bench(modelSnapshot(), false);
    await assert.rejects(
      at.take(handedOver({ wallet: NO_ADDRESS })),
      NOT_A_WALLET,
    );
    assert.deepEqual(at.read, []);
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
    assert.deepEqual(at.read, [], "nothing is read for it");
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

  test("a wallet that is no address is refused as any request's is", () => {
    const at = bench();
    assert.throws(() => at.exchange.give(NO_ADDRESS), NOT_A_WALLET);
    assert.throws(() => at.exchange.give("not-a-wallet"), NOT_A_WALLET);
  });

  test("what one exchange gives out, another takes as it was held", async () => {
    const giver = bench();
    const { wallet } = model();
    giver.history.kept = samplePoolPast();
    giver.held.set(wallet, await sampleWalletKept());
    const given = giver.exchange.give(wallet);
    const taker = bench();
    await taker.take(
      handedOver({ pool: given.pool, wallet, walletPast: given.wallet }),
    );
    assert.deepEqual(taker.history.seeded, [samplePoolPast()]);
    assert.deepEqual(taker.held.get(wallet), await sampleWalletKept());
  });
});
