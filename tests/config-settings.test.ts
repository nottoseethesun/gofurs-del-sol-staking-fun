/**
 * Tests for the settings loaders in `lib/config/settings.ts` that read
 * one whole file: where the server listens (`server.json`), how the
 * page and the server keep what is shown current (`page.json`), and
 * how a transaction is budgeted and followed (`transactions.json`).
 * `tests/network-settings.test.ts` covers the two loaders keyed by
 * network.
 *
 * Each loader reads the shipped defaults, then a file of the test's
 * own, then one override at a time on top of the shipped defaults. A
 * wrong value is refused with a message that names the file and the
 * key. This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  loadPageSettings,
  loadServerSettings,
  loadTxSettings,
} from "../lib/config/settings.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
  type WholeBounds,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** A whole `page.json` of the tests' own; no value is the shipped one. */
const PAGE_FILE = {
  refreshSeconds: 45,
  overviewCacheSeconds: 0,
  previewDelayMs: 0,
  walletsKept: 3,
  lockupPresetDays: [7, 30],
  readDeadlineSeconds: 5,
  historyDeadlineSeconds: 3_600,
};

/** `page.json`'s whole numbers, each with the least and the most it may be. */
const PAGE_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["refreshSeconds", 5, 3_600],
  ["overviewCacheSeconds", 0, 300],
  ["previewDelayMs", 0, 5_000],
  ["walletsKept", 1, 1_000],
  ["readDeadlineSeconds", 5, 600],
  ["historyDeadlineSeconds", 30, 3_600],
];

/** A whole `transactions.json` of the tests' own. */
const TX_FILE = {
  unitMarginPercent: 35,
  unitHeadroom: 1_500,
  priorityFee: { percentile: 75, minMicroLamports: 10, maxMicroLamports: 20 },
  signatureMinutes: 2,
  resendSeconds: 3,
  statusSeconds: 6,
  answerSeconds: 8,
  settleChecks: 7,
  validBlocks: 60,
  finalitySeconds: 0,
  waitSeconds: 9,
  remembered: 11,
};

/**
 * `transactions.json`'s whole numbers, each with its bounds. The two
 * ends of the priority fee are measured against each other too, so
 * they have tests of their own.
 */
const TX_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["unitMarginPercent", 0, 100],
  ["unitHeadroom", 0, 200_000],
  ["priorityFee.percentile", 0, 100],
  ["signatureMinutes", 2, 1_440],
  ["resendSeconds", 1, 30],
  ["statusSeconds", 1, 30],
  ["answerSeconds", 1, 120],
  ["settleChecks", 1, 100],
  ["validBlocks", 50, 300],
  ["finalitySeconds", 0, 300],
  ["waitSeconds", 1, 60],
  ["remembered", 1, 1_000],
];

describe("loadServerSettings", () => {
  test("ships listening on this computer only, at port 4747", () => {
    assert.deepEqual(loadServerSettings(shipped), {
      host: "127.0.0.1",
      port: 4747,
    });
  });

  test("an override changes the port, and leaves the host as shipped", () => {
    assert.deepEqual(
      loadServerSettings(overriding("server.json", { port: 5050 })),
      { host: "127.0.0.1", port: 5050 },
    );
  });

  test("takes each host that no other machine can reach", () => {
    for (const host of ["127.0.0.1", "::1", "localhost"]) {
      const read = onlyFile("server.json", { host, port: 5050 });
      assert.deepEqual(loadServerSettings(read), { host, port: 5050 });
    }
  });

  test("refuses a host another machine could reach, naming the file and the key", () => {
    for (const host of ["0.0.0.0", "::", "192.168.1.10", "example.com", ""]) {
      assert.equal(
        refusalOf(() =>
          loadServerSettings(overriding("server.json", { host })),
        ),
        'config server.json: "host" must be one of: 127.0.0.1, ::1, localhost',
        host,
      );
    }
  });

  test("holds the port to a whole number from 1 to 65535", () => {
    assertWholeBounds("server.json", [["port", 1, 65_535]], loadServerSettings);
  });

  test("refuses a key it does not take, and a file that lacks one", () => {
    assert.equal(
      refusalOf(() =>
        loadServerSettings(overriding("server.json", { stray: 1 })),
      ),
      "config server.json: the file has a key it does not take: stray",
    );
    assert.equal(
      refusalOf(() =>
        loadServerSettings(onlyFile("server.json", { host: "::1" })),
      ),
      'config server.json: "port" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("server.json", {
      _note: "the port my other app leaves free",
      _port: 0,
      port: 5050,
    });
    assert.deepEqual(loadServerSettings(read), {
      host: "127.0.0.1",
      port: 5050,
    });
  });
});

describe("loadPageSettings", () => {
  test("ships with the page reading again every 30 seconds, each time in milliseconds", () => {
    assert.deepEqual(loadPageSettings(shipped), {
      refreshMs: 30_000,
      overviewCacheMs: 5_000,
      previewDelayMs: 250,
      walletsKept: 20,
      lockupPresetDays: [90, 180, 365, 730],
      readDeadlineMs: 30_000,
      historyDeadlineMs: 600_000,
    });
  });

  test("turns each time given in seconds into milliseconds", () => {
    assert.deepEqual(loadPageSettings(onlyFile("page.json", PAGE_FILE)), {
      refreshMs: 45_000,
      overviewCacheMs: 0,
      previewDelayMs: 0,
      walletsKept: 3,
      lockupPresetDays: [7, 30],
      readDeadlineMs: 5_000,
      historyDeadlineMs: 3_600_000,
    });
  });

  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("page.json", { refreshSeconds: 45 });
    assert.deepEqual(loadPageSettings(read), {
      ...loadPageSettings(shipped),
      refreshMs: 45_000,
    });
  });

  test("gives each deadline in milliseconds, from 5 to 600 seconds and from 30 to 3,600", () => {
    const short = overriding("page.json", {
      readDeadlineSeconds: 5,
      historyDeadlineSeconds: 30,
    });
    assert.equal(loadPageSettings(short).readDeadlineMs, 5_000);
    assert.equal(loadPageSettings(short).historyDeadlineMs, 30_000);
    const long = overriding("page.json", {
      readDeadlineSeconds: 600,
      historyDeadlineSeconds: 3_600,
    });
    assert.equal(loadPageSettings(long).readDeadlineMs, 600_000);
    assert.equal(loadPageSettings(long).historyDeadlineMs, 3_600_000);
    assert.equal(
      refusalOf(() =>
        loadPageSettings(overriding("page.json", { readDeadlineSeconds: 601 })),
      ),
      'config page.json: "readDeadlineSeconds" must be a whole number from 5 to 600',
    );
    assert.equal(
      refusalOf(() =>
        loadPageSettings(
          overriding("page.json", { historyDeadlineSeconds: 29 }),
        ),
      ),
      'config page.json: "historyDeadlineSeconds" must be a whole number from 30 to 3600',
    );
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("page.json", PAGE_BOUNDS, loadPageSettings);
  });

  test("an override's lock-up presets replace the shipped ones whole", () => {
    for (const lockupPresetDays of [[30], [], [1, 36_500]]) {
      const read = overriding("page.json", { lockupPresetDays });
      assert.deepEqual(
        loadPageSettings(read).lockupPresetDays,
        lockupPresetDays,
      );
    }
  });

  test("refuses more than 8 lock-up presets, a preset given twice, and one out of 1 to 36500 days", () => {
    const refusal = (lockupPresetDays: unknown): string =>
      refusalOf(() =>
        loadPageSettings(overriding("page.json", { lockupPresetDays })),
      );
    assert.equal(
      refusal([1, 2, 3, 4, 5, 6, 7, 8, 9]),
      'config page.json: "lockupPresetDays" holds 9 entries; at most 8 are allowed',
    );
    assert.equal(
      refusal([30, 60, 30]),
      'config page.json: "lockupPresetDays[2]" repeats lockupPresetDays[0]: 30',
    );
    for (const days of [0, 36_501, 1.5, "90"]) {
      assert.equal(
        refusal([30, days]),
        'config page.json: "lockupPresetDays[1]" must be a whole number from 1 to 36500',
      );
    }
    for (const notList of [null, 90, "90, 180"]) {
      assert.equal(
        refusal(notList),
        'config page.json: "lockupPresetDays" must be an array',
      );
    }
  });

  test("refuses a key it does not take, and a file that lacks one", () => {
    assert.equal(
      refusalOf(() => loadPageSettings(overriding("page.json", { stray: 1 }))),
      "config page.json: the file has a key it does not take: stray",
    );
    const { walletsKept: _left, ...lacking } = PAGE_FILE;
    assert.equal(
      refusalOf(() => loadPageSettings(onlyFile("page.json", lacking))),
      'config page.json: "walletsKept" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("page.json", {
      _note: "slower, for a metered connection",
      _refreshSeconds: 1,
      refreshSeconds: 45,
    });
    assert.equal(loadPageSettings(read).refreshMs, 45_000);
  });
});

describe("loadTxSettings", () => {
  test("ships with a 20 percent margin, and each time in milliseconds", () => {
    assert.deepEqual(loadTxSettings(shipped), {
      unitMarginPercent: 20,
      unitHeadroom: 20_000,
      priorityFee: {
        percentile: 60,
        minMicroLamports: 1_000,
        maxMicroLamports: 250_000,
      },
      signatureMs: 3_600_000,
      resendMs: 4_000,
      statusMs: 2_000,
      answerMs: 20_000,
      settleChecks: 5,
      validBlocks: 150,
      finalityMs: 45_000,
      waitMs: 20_000,
      remembered: 50,
    });
  });

  test("turns each time given in seconds or minutes into milliseconds", () => {
    assert.deepEqual(loadTxSettings(onlyFile("transactions.json", TX_FILE)), {
      unitMarginPercent: 35,
      unitHeadroom: 1_500,
      priorityFee: {
        percentile: 75,
        minMicroLamports: 10,
        maxMicroLamports: 20,
      },
      signatureMs: 120_000,
      resendMs: 3_000,
      statusMs: 6_000,
      answerMs: 8_000,
      settleChecks: 7,
      validBlocks: 60,
      finalityMs: 0,
      waitMs: 9_000,
      remembered: 11,
    });
  });

  test("an override of one key inside the priority fee leaves the others as shipped", () => {
    const read = overriding("transactions.json", {
      priorityFee: { percentile: 75 },
    });
    assert.deepEqual(loadTxSettings(read), {
      ...loadTxSettings(shipped),
      priorityFee: {
        percentile: 75,
        minMicroLamports: 1_000,
        maxMicroLamports: 250_000,
      },
    });
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("transactions.json", TX_BOUNDS, loadTxSettings);
  });

  test("holds each end of the priority fee to 0 through 100,000,000", () => {
    for (const fee of [0, 100_000_000]) {
      const read = overriding("transactions.json", {
        priorityFee: { minMicroLamports: fee, maxMicroLamports: fee },
      });
      assert.equal(loadTxSettings(read).priorityFee.minMicroLamports, fee);
      assert.equal(loadTxSettings(read).priorityFee.maxMicroLamports, fee);
    }
    for (const end of ["minMicroLamports", "maxMicroLamports"]) {
      for (const fee of [-1, 100_000_001, 0.5, "1000"]) {
        const read = overriding("transactions.json", {
          priorityFee: { [end]: fee },
        });
        assert.equal(
          refusalOf(() => loadTxSettings(read)),
          `config transactions.json: "priorityFee.${end}" must be a whole number from 0 to 100000000`,
        );
      }
    }
  });

  test("refuses a least priority fee above the most, naming both", () => {
    const above = overriding("transactions.json", {
      priorityFee: { minMicroLamports: 5, maxMicroLamports: 4 },
    });
    assert.equal(
      refusalOf(() => loadTxSettings(above)),
      'config transactions.json: "priorityFee.minMicroLamports" must be at most priorityFee.maxMicroLamports (4)',
    );
    const aboveShipped = overriding("transactions.json", {
      priorityFee: { minMicroLamports: 250_001 },
    });
    assert.equal(
      refusalOf(() => loadTxSettings(aboveShipped)),
      'config transactions.json: "priorityFee.minMicroLamports" must be at most priorityFee.maxMicroLamports (250000)',
    );
  });

  test("takes a least priority fee that equals the most", () => {
    const read = overriding("transactions.json", {
      priorityFee: { minMicroLamports: 5, maxMicroLamports: 5 },
    });
    assert.deepEqual(loadTxSettings(read).priorityFee, {
      percentile: 60,
      minMicroLamports: 5,
      maxMicroLamports: 5,
    });
  });

  test("refuses a key it does not take, at the file's top and inside the priority fee", () => {
    const refusal = (override: unknown): string =>
      refusalOf(() =>
        loadTxSettings(overriding("transactions.json", override)),
      );
    assert.equal(
      refusal({ stray: 1 }),
      "config transactions.json: the file has a key it does not take: stray",
    );
    assert.equal(
      refusal({ priorityFee: { stray: 1 } }),
      'config transactions.json: "priorityFee" has a key it does not take: stray',
    );
    assert.equal(
      refusal({ priorityFee: 1_000 }),
      'config transactions.json: "priorityFee" must be an object',
    );
  });

  test("refuses a file that lacks a key, inside the priority fee too", () => {
    const { remembered: _left, ...lacking } = TX_FILE;
    assert.equal(
      refusalOf(() => loadTxSettings(onlyFile("transactions.json", lacking))),
      'config transactions.json: "remembered" is missing',
    );
    const partFee = {
      ...TX_FILE,
      priorityFee: { percentile: 75, maxMicroLamports: 20 },
    };
    assert.equal(
      refusalOf(() => loadTxSettings(onlyFile("transactions.json", partFee))),
      'config transactions.json: "priorityFee.minMicroLamports" is missing',
    );
  });

  test("passes over keys that start with _, inside the priority fee too", () => {
    const read = overriding("transactions.json", {
      _note: "pay more when the network is busy",
      priorityFee: { _percentile: 101, percentile: 75 },
    });
    assert.equal(loadTxSettings(read).priorityFee.percentile, 75);
  });
});
