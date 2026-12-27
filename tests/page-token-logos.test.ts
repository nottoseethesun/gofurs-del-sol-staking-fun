/**
 * Tests of how the page gets the logo of a token
 * (`app/staking/ui/token-logos.ts`): from the copy that the browser
 * stores, and from the app's server.
 *
 * What is held is the order of the two, and what is shown when one of them
 * fails: the copy at once and with no request, the server's in its place
 * where it is another picture, and never a picture that the browser cannot
 * decode. Without either, nothing is shown, and the answer says so.
 *
 * No browser is used. A stand-in decodes and shows, and notes what it was
 * given. The pictures are made-up bytes.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import {
  COIN_LOGO,
  STAKING_LOGO,
  readTokenLogo,
} from "../app/staking/ui/token-logos.ts";
import { base64Of } from "../lib/base64.ts";
import { ApiError, NOT_ANSWERING } from "../lib/ui/api.ts";
import type { StoreOutcome } from "../lib/ui/browser-store.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";

/** Where the server has its logo. */
const ADDRESS = "/token-logo.png";

/** A picture, and another one. */
const PICTURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 1, 2, 3);
const OTHER = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 9, 8);

/** What the page logged in the test under way. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/** How a visit goes. */
interface VisitOptions {
  /** Whether the server has saved a logo; it has when left out. */
  readonly saved?: boolean;
  /** The server's picture, or how it fails. */
  readonly server: Uint8Array | Error;
  /** What the browser stores as the page opens; nothing when left out. */
  readonly stored?: unknown;
  /** The pictures that the browser cannot decode. */
  readonly damaged?: ReadonlyArray<Uint8Array>;
  /** How a write ends; `kept` when left out. */
  readonly writes?: StoreOutcome;
}

/** What came of a visit. */
interface Visit {
  /** Each step, in order: a picture shown, or the server asked. */
  readonly steps: ReadonlyArray<string>;
  /** Whether the page says that it shows a logo. */
  readonly isShown: boolean;
  /** Each value the browser was given to store. */
  readonly stored: ReadonlyArray<unknown>;
}

/**
 * Names a picture as an image's address has it.
 *
 * @param picture - The picture.
 * @returns The address.
 */
function addressOf(picture: Uint8Array): string {
  return `data:image/png;base64,${base64Of(picture)}`;
}

/**
 * Opens the page once.
 *
 * @param options - How the visit goes.
 * @returns What came of it.
 */
async function visit(options: VisitOptions): Promise<Visit> {
  const steps: Array<string> = [];
  const stored: Array<unknown> = [];
  const damaged = (options.damaged ?? []).map(addressOf);
  const isShown = await readTokenLogo({
    name: COIN_LOGO.name,
    address: options.saved === false ? null : ADDRESS,
    load: async (address) => {
      steps.push(`asked ${address}`);
      await Promise.resolve();
      if (options.server instanceof Error) {
        throw options.server;
      }
      return options.server;
    },
    store: {
      read: () => options.stored ?? null,
      write: (value) => {
        stored.push(value);
        return options.writes ?? "kept";
      },
    },
    decode: async (address) => {
      await Promise.resolve();
      if (damaged.includes(address)) {
        throw new DOMException("The source is no image.", "EncodingError");
      }
    },
    show: (address) => {
      steps.push(`shown ${address}`);
    },
  });
  return { steps, isShown, stored };
}

/**
 * Lists what the page logged.
 *
 * @returns Each line's level and text.
 */
function logged(): Array<readonly [string, string]> {
  return lines.map(({ level, line }) => [level, line]);
}

/** The server's refusal when its file is gone, and its silence. */
const FAILURES: ReadonlyArray<ApiError> = [
  new ApiError("The app does not have that file.", 404),
  new ApiError(NOT_ANSWERING, 0),
];

describe("a token's logo, at the first visit", () => {
  test("comes from the app's server, and the browser stores it", async () => {
    assert.deepEqual(await visit({ server: PICTURE }), {
      steps: [`asked ${ADDRESS}`, `shown ${addressOf(PICTURE)}`],
      isShown: true,
      stored: [base64Of(PICTURE)],
    });
    assert.deepEqual(logged(), [
      ["log", "[stored] stored: the coin's logo, 12 characters"],
    ]);
  });

  test("is not there when the request fails: nothing is shown, and the log says why", async () => {
    for (const server of FAILURES) {
      assert.deepEqual(await visit({ server }), {
        steps: [`asked ${ADDRESS}`],
        isShown: false,
        stored: [],
      });
    }
    assert.deepEqual(
      logged().map(([level, line]) => [level, line.slice(0, 50)]),
      FAILURES.map(() => [
        "warn",
        "[page] WARN the app did not give the coin's logo: ",
      ]),
    );
  });

  test("is not there when the app has none saved: it is not asked for, and nothing is shown", async () => {
    const visited = await visit({ saved: false, server: PICTURE });
    assert.deepEqual(visited, { steps: [], isShown: false, stored: [] });
    assert.deepEqual(logged(), [
      ["log", "[page] the app has not saved the coin's logo"],
    ]);
  });

  test("is shown all the same when the browser stores nothing", async () => {
    for (const writes of ["refused", "full"] as const) {
      const { steps } = await visit({ server: PICTURE, writes });
      assert.equal(steps.at(-1), `shown ${addressOf(PICTURE)}`);
    }
    assert.deepEqual(logged(), []);
  });
});

describe("a token's logo, at a later visit", () => {
  const stored = base64Of(PICTURE);

  test("is the browser's copy at once, before the server is asked, and stays when the server has the same", async () => {
    const visited = await visit({ stored, server: PICTURE });
    assert.deepEqual(visited, {
      steps: [`shown ${addressOf(PICTURE)}`, `asked ${ADDRESS}`],
      isShown: true,
      stored: [],
    });
    assert.deepEqual(logged(), [
      ["log", "[stored] found in this browser: the coin's logo"],
    ]);
  });

  test("is the browser's copy when the request for it fails", async () => {
    for (const server of FAILURES) {
      const visited = await visit({ stored, server });
      assert.deepEqual(visited, {
        steps: [`shown ${addressOf(PICTURE)}`, `asked ${ADDRESS}`],
        isShown: true,
        stored: [],
      });
    }
  });

  test("is the browser's copy when the app has none saved", async () => {
    const visited = await visit({ stored, saved: false, server: PICTURE });
    assert.deepEqual(visited, {
      steps: [`shown ${addressOf(PICTURE)}`],
      isShown: true,
      stored: [],
    });
  });

  test("becomes the server's where that is another picture, on the page and in the browser", async () => {
    const visited = await visit({ stored, server: OTHER });
    assert.deepEqual(visited, {
      steps: [
        `shown ${addressOf(PICTURE)}`,
        `asked ${ADDRESS}`,
        `shown ${addressOf(OTHER)}`,
      ],
      isShown: true,
      stored: [base64Of(OTHER)],
    });
  });
});

describe("a picture that the browser cannot show", () => {
  const stored = base64Of(PICTURE);
  const damaged = [PICTURE];

  test("is as good as none when it is the browser's copy: the server's takes its place", async () => {
    const visited = await visit({ stored, damaged, server: OTHER });
    assert.deepEqual(visited, {
      steps: [`asked ${ADDRESS}`, `shown ${addressOf(OTHER)}`],
      isShown: true,
      stored: [base64Of(OTHER)],
    });
    assert.deepEqual(logged()[0], [
      "warn",
      "[page] WARN this browser cannot show the coin's logo, as it stores it: The source is no image.",
    ]);
  });

  test("is never shown nor stored when it is the server's: the browser's copy stays", async () => {
    const visited = await visit({
      stored: base64Of(OTHER),
      damaged,
      server: PICTURE,
    });
    assert.deepEqual(visited, {
      steps: [`shown ${addressOf(OTHER)}`, `asked ${ADDRESS}`],
      isShown: true,
      stored: [],
    });
  });

  test("leaves nothing to show when both are damaged", async () => {
    const visited = await visit({ stored, damaged, server: PICTURE });
    assert.deepEqual(visited, {
      steps: [`asked ${ADDRESS}`],
      isShown: false,
      stored: [],
    });
  });
});

describe("what the browser stores under a logo's key", () => {
  test("counts as no copy when it is of another shape", async () => {
    for (const stored of [
      "",
      "not base64!",
      `${addressOf(PICTURE)}`,
      '"); background: url("https://logo.test/',
      7,
      true,
      [base64Of(PICTURE)],
      { png: base64Of(PICTURE) },
    ]) {
      const visited = await visit({ stored, server: new Error("silent") });
      assert.deepEqual(
        visited,
        { steps: [`asked ${ADDRESS}`], isShown: false, stored: [] },
        JSON.stringify(stored),
      );
    }
  });
});

describe("the two logos", () => {
  test("have nothing in common: neither takes the other's place, in the browser or on the page", () => {
    const [coin, staking] = [COIN_LOGO, STAKING_LOGO].map((logo) =>
      Object.values(logo),
    );
    assert.deepEqual(coin, [
      "the coin's logo",
      "gofurs-del-sol-staking:logo",
      "--gofurs-coin-logo",
      "gofurs-with-coin-logo",
    ]);
    assert.deepEqual(staking, [
      "the staking token's logo",
      "gofurs-del-sol-staking:staking-logo",
      "--gofurs-staking-logo",
      "gofurs-with-staking-logo",
    ]);
  });
});
