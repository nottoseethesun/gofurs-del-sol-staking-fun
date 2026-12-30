/**
 * Tests of a wallet's stakes over time and of its calendar file, as
 * the staking service serves them (`lib/staking/service.ts`: `history`,
 * `historyProgress` and `calendar`).
 *
 * The wallet is the hand-worked one of `helpers/service-wallet.ts`. Its
 * past is on the chain held in memory:
 *
 * - Its open stake, number 0, was made 100 days before the chain's
 *   clock. One claim, 30 days later, paid it 0.5 GOFURS and 0.25 SOL.
 * - Number 1 held an earlier stake: 4 GOFURS for 60 days, made 300 days
 *   before the chain's clock and unstaked 200 days before it. Its
 *   unstake paid 0.1 SOL of rewards, and returned its 4 GOFURS.
 * - Number 2 was never used.
 *
 * The settings are those of `helpers/service-fakes.ts`: the look for
 * more stakes ends after one never-used number, a wallet's past is
 * kept for 60,000 ms, a calendar entry lasts 15 minutes and its
 * reminder is 6 hours before.
 *
 * None of these transactions is final: each one's slot is above the
 * newest final slot the chain held in memory tells of. So each read of
 * the past lists every number whole. What a read does once the past
 * is final is tested in `service-kept.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import type { PastTransaction } from "../lib/chain/past-transaction.ts";
import type { CalendarFormat } from "../lib/staking/api-paths.ts";
import type { StakingService } from "../lib/staking/service.ts";
import type { CalendarFileView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { gate } from "./helpers/base-held-reads.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import {
  historyOf,
  pastReadsOf,
  serviceHarness,
  underWay,
} from "./helpers/service-fakes.ts";
import {
  claimCall,
  depositCall,
  pastOf,
  putPast,
  transferFrom,
  withdrawCall,
  type PastAbout,
} from "./helpers/service-past.ts";
import {
  receiptOf,
  walletWorld,
  type WalletWorld,
} from "./helpers/service-wallet.ts";
import {
  DAY,
  GOFURS,
  WORLD_TIME,
  type ServiceWorld,
} from "./helpers/service-world.ts";

/** The hand-worked wallet's world, with the wallet's past on the chain. */
interface PastWorld {
  /** The hand-worked wallet's world. */
  readonly made: WalletWorld;
  /** The receipt of stake number 1, which has been unstaked. */
  readonly earlier: Address;
  /** The accounts a past call on the open stake's receipt names. */
  readonly about: PastAbout;
  /** The transactions of the open stake so far, newest first. */
  readonly soFar: ReadonlyArray<PastTransaction>;
}

/** What the service says of a wallet whose past is not being read. */
const NOT_READING = { reading: false, numbers: 0, transactions: 0 };

/**
 * Puts the hand-worked wallet's past on its world's chain.
 *
 * @returns The world, and the receipt of the stake that ended.
 */
async function pastWorld(): Promise<PastWorld> {
  const made = await walletWorld();
  const { world, wallet } = made;
  const earlier = await receiptOf(world, wallet, 1);
  const about = (receipt: Address): PastAbout => ({
    program: world.pool.program,
    stakePool: world.pool.stakePool,
    wallet,
    receipt,
  });
  const soFar = [
    pastOf("claimed-stake-0", made.stakedAt + 30n * DAY, [
      claimCall(about(made.receipt), [
        transferFrom(world.tokenRewards.vault, 500_000n),
        transferFrom(world.solRewards.vault, 250_000_000n),
      ]),
    ]),
    pastOf("made-stake-0", made.stakedAt, [
      depositCall(about(made.receipt), {
        nonce: 0,
        amount: 10n * GOFURS,
        lockupSeconds: 1_095n * DAY,
      }),
    ]),
  ];
  putPast(world.chain, made.receipt, soFar);
  putPast(world.chain, earlier, [
    pastOf("ended-stake-1", WORLD_TIME - 200n * DAY, [
      withdrawCall(about(earlier), [
        transferFrom(world.vault, 4n * GOFURS),
        transferFrom(world.solRewards.vault, 100_000_000n),
      ]),
    ]),
    pastOf("made-stake-1", WORLD_TIME - 300n * DAY, [
      depositCall(about(earlier), {
        nonce: 1,
        amount: 4n * GOFURS,
        lockupSeconds: 60n * DAY,
      }),
    ]),
  ]);
  return { made, earlier, about: about(made.receipt), soFar };
}

/**
 * What the chain was asked since a moment a test noted.
 *
 * @param world - The world.
 * @param since - How many requests the chain had been asked by then.
 * @returns The name of each request made after it, in order.
 */
function askedSince(world: ServiceWorld, since: number): Array<string> {
  return world.chain.asked.slice(since);
}

/**
 * Asks for a calendar file as a page does that keeps nothing, and that
 * waits for the answer.
 *
 * @param service - The service.
 * @param wallet - The wallet.
 * @param format - The kind of file.
 * @param zone - The page's time zone.
 * @returns The file.
 */
async function calendarOf(
  service: StakingService,
  wallet: string,
  format: CalendarFormat,
  zone = "UTC",
): Promise<CalendarFileView> {
  return service.calendar({ wallet, format, zone }, underWay());
}

describe("history", () => {
  test("a wallet's stakes over time: the one that ended with what it was paid, and the open one with what it may claim", async () => {
    const { made, earlier } = await pastWorld();
    const { world, wallet } = made;
    const { service } = serviceHarness(world);
    const view = await historyOf(service, wallet);
    assert.deepEqual(view, {
      wallet,
      chainTime: 1_800_000_000_000,
      stakes: [
        {
          nonce: 1,
          receipt: earlier,
          open: false,
          amount: "4000000",
          lockupSeconds: 5_184_000,
          depositedAt: Number(WORLD_TIME - 300n * DAY) * 1_000,
          unlocksAt: Number(WORLD_TIME - 240n * DAY) * 1_000,
          endedAt: Number(WORLD_TIME - 200n * DAY) * 1_000,
          weight: 1,
          shares: "4000000",
          paid: ["0", "100000000"],
          claimable: ["0", "0"],
          claims: 0,
          depositSignature: "made-stake-1",
          withdrawSignature: "ended-stake-1",
        },
        {
          nonce: 0,
          receipt: made.receipt,
          open: true,
          amount: "10000000",
          lockupSeconds: 94_608_000,
          depositedAt: 1_791_360_000_000,
          unlocksAt: 1_885_968_000_000,
          endedAt: null,
          weight: 2,
          shares: "20000000",
          paid: ["500000", "250000000"],
          claimable: ["200000", "1000000000"],
          claims: 1,
          depositSignature: "made-stake-0",
          withdrawSignature: null,
        },
      ],
      complete: true,
      /*- Numbers 0 and 1 were used. Number 2 never was, which ends the
          look. */
      numbersRead: 3,
      readAt: CLOCK_START,
    });
  });

  test("the past is asked of the providers of the past alone, once they have got as far as the open stakes were read, and everything else of the chain's other endpoints", async () => {
    const { made } = await pastWorld();
    const { made: other } = await pastWorld();
    const { world, wallet } = made;
    assert.equal(other.wallet, wallet, "both chains hold the same wallet");
    const waited: Array<bigint> = [];
    const { service } = serviceHarness(world, {
      past: {
        ...pastReadsOf(other.world.chain.client),
        reach: async (slot) => {
          waited.push(slot);
        },
      },
    });
    const view = await historyOf(service, wallet);
    assert.equal(view.stakes.length, 2);
    assert.deepEqual(waited, [world.chain.state.slot]);
    assert.deepEqual(
      new Set(other.world.chain.asked),
      new Set(["tip", "signatures", "transaction"]),
    );
    for (const method of ["signatures", "transaction"] as const) {
      assert.equal(world.chain.asked.includes(method), false, method);
    }
  });

  test("a wallet with no stake has no history, after one never-used number", async () => {
    const { made } = await pastWorld();
    const { service } = serviceHarness(made.world);
    const stranger = dummyAddress(51);
    assert.deepEqual(await historyOf(service, stranger), {
      wallet: stranger,
      chainTime: 1_800_000_000_000,
      stakes: [],
      complete: true,
      numbersRead: 1,
      readAt: CLOCK_START,
    });
  });

  test("the past is kept for the configured time, while the open stakes are read again sooner", async () => {
    const { made } = await pastWorld();
    const { world, wallet } = made;
    const { service, clock } = serviceHarness(world);
    await historyOf(service, wallet);
    const asked = world.chain.asked.length;
    await clock.advance(59_999);
    const kept = await historyOf(service, wallet);
    assert.equal(kept.readAt, CLOCK_START);
    assert.deepEqual(askedSince(world, asked), ["accounts"]);
    await clock.advance(1);
    const read = await historyOf(service, wallet);
    assert.equal(read.readAt, CLOCK_START + 60_000);
    /*- The newest final slot is asked for, and then each number's list
        is read again. The transactions are not: a past transaction
        never changes, so each is read once. */
    assert.deepEqual(askedSince(world, asked), [
      "accounts",
      "tip",
      "signatures",
      "signatures",
      "signatures",
    ]);
  });

  test("asked fresh, the open stakes and the past are read again at once", async () => {
    const { made, about, soFar } = await pastWorld();
    const { world, wallet } = made;
    const { service } = serviceHarness(world);
    const first = await historyOf(service, wallet);
    assert.equal(first.stakes[1]?.open, true);
    const asked = world.chain.asked.length;
    /*- The open stake is unstaked, which pays what it may claim: 0.2
        GOFURS and 1 SOL, on top of its one claim. */
    await world.closeStake(wallet, 0);
    putPast(world.chain, made.receipt, [
      pastOf("ended-stake-0", WORLD_TIME, [
        withdrawCall(about, [
          transferFrom(world.vault, 10n * GOFURS),
          transferFrom(world.tokenRewards.vault, 200_000n),
          transferFrom(world.solRewards.vault, 1_000_000_000n),
        ]),
      ]),
      ...soFar,
    ]);
    const fresh = await historyOf(service, wallet, true);
    assert.deepEqual(
      fresh.stakes.map(({ nonce, open, endedAt, paid }) => ({
        nonce,
        open,
        endedAt,
        paid,
      })),
      [
        {
          nonce: 1,
          open: false,
          endedAt: Number(WORLD_TIME - 200n * DAY) * 1_000,
          paid: ["0", "100000000"],
        },
        {
          nonce: 0,
          open: false,
          endedAt: 1_800_000_000_000,
          paid: ["700000", "1250000000"],
        },
      ],
    );
    assert.equal(fresh.complete, true);
    /*- Of the stake's three transactions, only the new one is read:
        the other two were read before, and a past transaction never
        changes. */
    assert.deepEqual(askedSince(world, asked), [
      "accounts",
      "tip",
      "signatures",
      "transaction",
      "signatures",
      "signatures",
    ]);
  });

  test("a past transaction the endpoint has no record of: the open stake is still shown, and the view says it is not complete", async () => {
    const { made } = await pastWorld();
    const { world, wallet } = made;
    const { service } = serviceHarness(world);
    world.chain.transactions.delete("made-stake-0");
    const view = await historyOf(service, wallet);
    assert.equal(view.complete, false);
    assert.deepEqual(
      view.stakes.map(({ nonce, open, paid, claims, depositSignature }) => ({
        nonce,
        open,
        paid,
        claims,
        depositSignature,
      })),
      [
        {
          nonce: 1,
          open: false,
          paid: ["0", "100000000"],
          claims: 0,
          depositSignature: "made-stake-1",
        },
        {
          nonce: 0,
          open: true,
          paid: null,
          claims: null,
          depositSignature: null,
        },
      ],
    );
    assert.equal(view.stakes[1]?.amount, "10000000");
    assert.deepEqual(view.stakes[1]?.claimable, ["200000", "1000000000"]);
  });
});

describe("historyProgress", () => {
  test("the progress says how far a read of the wallet's past has got, and nothing before or after it", async () => {
    const { made } = await pastWorld();
    const { world, wallet } = made;
    const reached = gate();
    const goOn = gate();
    /*- The read is held as it asks for its third transaction: the
        first of stake number 1. */
    const chain: ChainClient = {
      ...world.chain.client,
      transaction: async (signature, signal) => {
        if (signature === "made-stake-1") {
          reached.open();
          await goOn.opened;
        }
        return world.chain.client.transaction(signature, signal);
      },
    };
    const { service } = serviceHarness(world, { chain });
    assert.deepEqual(
      await service.historyProgress(wallet, underWay()),
      NOT_READING,
    );
    const reading = historyOf(service, wallet);
    await reached.opened;
    assert.deepEqual(await service.historyProgress(wallet, underWay()), {
      reading: true,
      numbers: 1,
      transactions: 2,
    });
    /*- Another wallet's past is not being read. */
    assert.deepEqual(
      await service.historyProgress(dummyAddress(51), underWay()),
      NOT_READING,
    );
    goOn.open();
    const view = await reading;
    assert.equal(view.complete, true);
    assert.deepEqual(
      await service.historyProgress(wallet, underWay()),
      NOT_READING,
    );
  });

  test("a read of the past that fails leaves no progress behind, and is not kept", async () => {
    const { made } = await pastWorld();
    const { world, wallet } = made;
    const { service } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "signatures" ? new Error("the endpoint is down") : null;
    await assert.rejects(historyOf(service, wallet), {
      message: "the endpoint is down",
    });
    assert.deepEqual(
      await service.historyProgress(wallet, underWay()),
      NOT_READING,
    );
    world.chain.state.failure = null;
    const view = await historyOf(service, wallet);
    assert.equal(view.complete, true);
    assert.equal(view.stakes.length, 2);
  });
});

describe("calendar", () => {
  test("a time zone this computer does not know is refused, before anything is read", async () => {
    const { made } = await pastWorld();
    const { service } = serviceHarness(made.world);
    await assert.rejects(
      calendarOf(service, made.wallet, "ics", "Mars/Olympus_Mons"),
      {
        name: "UserError",
        status: 400,
        message: "The calendar file needs a time zone the app knows.",
      },
    );
    assert.deepEqual(made.world.chain.asked, []);
  });

  test("a wallet with no stake is refused, in words the page can show", async () => {
    const { made } = await pastWorld();
    const { service } = serviceHarness(made.world);
    await assert.rejects(calendarOf(service, dummyAddress(51), "ics"), {
      name: "UserError",
      status: 422,
      message: "This wallet has no stake to put in a calendar.",
    });
  });

  test("the file gives each open stake's unlock, the transaction that made it, and the settings' names, entry length and reminder", async () => {
    const { made } = await pastWorld();
    const { world, wallet } = made;
    const { service, trouble } = serviceHarness(world);
    const file = await calendarOf(service, wallet, "outlook-csv");
    assert.equal(file.filename, "gofurs-stake-unlocks-outlook.csv");
    assert.equal(file.type, "text/csv;charset=utf-8");
    assert.equal(file.stakes, 1);
    assert.equal(file.withoutTransaction, 0);
    /*- The stake unlocks on 2029-10-06 at 08:00 UTC. Its entry lasts
        15 minutes, and its reminder is 6 hours before. */
    const expected = [
      '"Unlock: 10 GOFURS stake (stake 1)","10/06/2029","08:00 AM","10/06/2029","08:15 AM","False","True","10/06/2029","02:00 AM"',
      "Blockchain: Solana (a test network)",
      "Token: Gofurs for tests (GOFURS)",
      `Token Contract Address: ${world.pool.mint}`,
      "Unlocks: Saturday, 2029-10-06 08:00 UTC",
      "Staking Tokens to Return: 20 sGOFURS",
      `Stake Receipt: ${made.receipt}`,
      "Staking Transaction: made-stake-0",
      `Wallet: ${wallet}`,
      "Written by Staking under test on 2026-10-07 12:00 UTC. A reminder is set 6 hours before.",
    ];
    for (const part of expected) {
      assert.ok(file.content.includes(part), `the file holds: ${part}`);
    }
    assert.deepEqual(trouble, []);
  });

  test("each format has its own file name and type, and a CSV file gives its times in the page's zone", async () => {
    const { made } = await pastWorld();
    const { service } = serviceHarness(made.world);
    const ics = await calendarOf(service, made.wallet, "ics");
    assert.equal(ics.filename, "gofurs-stake-unlocks.ics");
    assert.equal(ics.type, "text/calendar;charset=utf-8");
    /*- An iCalendar entry names its moments in UTC: when the file was
        written, the unlock, the entry's end, and the reminder. */
    const lines = ics.content.split(/\r?\n/);
    for (const line of [
      "DTSTAMP:20261007T120000Z",
      "DTSTART:20291006T080000Z",
      "DTEND:20291006T081500Z",
      "TRIGGER:-PT6H",
    ]) {
      assert.ok(lines.includes(line), `the file holds: ${line}`);
    }
    const google = await calendarOf(
      service,
      made.wallet,
      "google-csv",
      "America/Chicago",
    );
    assert.equal(google.filename, "gofurs-stake-unlocks-google.csv");
    assert.equal(google.type, "text/csv;charset=utf-8");
    /*- Chicago is five hours behind UTC in early October. */
    assert.ok(
      google.content.includes(
        "Unlocks: Saturday, 2029-10-06 08:00 UTC / " +
          "Saturday, 2029-10-06 03:00 America/Chicago",
      ),
    );
    assert.ok(
      google.content.includes(
        '"Unlock: 10 GOFURS stake (stake 1)","10/06/2029","03:00 AM","10/06/2029","03:15 AM"',
      ),
    );
  });

  test("when the wallet's past cannot be read, the file is still written, says how many stakes lack their transaction, and the log says why", async () => {
    const { made } = await pastWorld();
    const { world, wallet } = made;
    const { service, trouble } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "signatures" ? new Error("the endpoint is down") : null;
    const file = await calendarOf(service, wallet, "outlook-csv");
    assert.equal(file.stakes, 1);
    assert.equal(file.withoutTransaction, 1);
    assert.ok(file.content.includes("Staking Transaction: ---"));
    assert.ok(file.content.includes("Unlocks: Saturday, 2029-10-06 08:00 UTC"));
    assert.deepEqual(trouble, [
      `[staking] could not read the transactions that made the stakes of ${wallet}: the endpoint is down`,
    ]);
  });

  test("a stake whose past lists no transaction lacks its transaction too", async () => {
    const { world, wallet } = await walletWorld();
    const { service, trouble } = serviceHarness(world);
    const file = await calendarOf(service, wallet, "outlook-csv");
    assert.equal(file.stakes, 1);
    assert.equal(file.withoutTransaction, 1);
    assert.ok(file.content.includes("Staking Transaction: ---"));
    assert.deepEqual(trouble, []);
  });
});
