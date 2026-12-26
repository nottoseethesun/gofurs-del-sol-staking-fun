/**
 * Tests of what page code may reach through one module alone
 * (`PAGE_DOORS` in `eslint.config.ts`, `npm run lint:js`): the server
 * through `lib/ui/api.ts`, the browser's storage through
 * `lib/ui/browser-store.ts`, and the console through
 * `lib/ui/page-log.ts`. Each of the three is held to the bans of the
 * other two. Code that is no page is held to none.
 *
 * Each test lints a few lines as if they were a file at a path. Each
 * ban's message names the module to use.
 *
 * @module
 */
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ESLint } from "eslint";
import { messageOf, passOf, rulesBroken } from "./helpers/scripts-lint.ts";

/** A file of page code, in the folder the page's shared parts are in. */
const SHARED_PAGE_FILE = "lib/ui/sample-ui.ts";

/** A file of the app's own page. */
const APP_PAGE_FILE = "app/staking/ui/sample-ui.ts";

/** A file of the app's server, which is Node code. */
const SERVER_FILE = "app/staking/server/sample.ts";

/** A file of the app's own code, which is no page and no test. */
const LIB_FILE = "lib/chain/sample.ts";

/** A file of a tool an npm script runs. */
const TOOL_FILE = "scripts/sample/index.ts";

/** A test. */
const TEST_FILE = "tests/sample.test.ts";

/** The page's one module that sends requests. */
const API_FILE = "lib/ui/api.ts";

/** The page's one module that reaches the browser's storage. */
const STORE_FILE = "lib/ui/browser-store.ts";

/** The page's one module that writes to the console. */
const LOG_FILE = "lib/ui/page-log.ts";

/** A request, as page code would send one itself. */
const REQUEST = 'void fetch("/api/status");';

/** Each store a browser gives a page, by the global that reaches it. */
const STORES: ReadonlyArray<string> = [
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "caches",
  "cookieStore",
];

/** Each way to name a global: by itself, or through the window. */
const OWNERS: ReadonlyArray<string> = ["", "window.", "self.", "globalThis."];

describe("a request from page code", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("is refused in the app's page, and in the page code it shares", async () => {
    for (const path of [SHARED_PAGE_FILE, APP_PAGE_FILE]) {
      assert.deepEqual(
        await rulesBroken(pass, path, REQUEST),
        ["no-restricted-globals"],
        path,
      );
    }
  });

  test("is refused each way to send one, by any name for the window", async () => {
    for (const code of [
      'void window.fetch("/api/status");',
      'void self.fetch("/api/status");',
      'void globalThis.fetch("/api/status");',
      "export const request = new XMLHttpRequest();",
      'export const socket = new WebSocket("wss://example.invalid");',
      'export const events = new EventSource("/api/events");',
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, SHARED_PAGE_FILE, code),
        ["no-restricted-globals"],
        code,
      );
    }
  });

  test("is sent by the page's api module, and by code that is no page", async () => {
    for (const path of [
      API_FILE,
      SERVER_FILE,
      "lib/http/sample.ts",
      TOOL_FILE,
      TEST_FILE,
    ]) {
      assert.deepEqual(await rulesBroken(pass, path, REQUEST), [], path);
    }
  });

  test("is not the naming of a request's type, nor a call of the page's own io", async () => {
    for (const code of [
      "export type Send = typeof fetch;",
      "export function send(io: { fetch: () => void }): void {\n  io.fetch();\n}",
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, SHARED_PAGE_FILE, code),
        [],
        code,
      );
    }
  });

  test("is refused with the way to send one: through lib/ui/api.ts", async () => {
    assert.equal(
      await messageOf(pass, APP_PAGE_FILE, REQUEST),
      "Unexpected use of 'fetch'. Reach the server through lib/ui/api.ts " +
        "(getJson, postJson): it sets the action header every change " +
        "needs, and reads every answer's error.",
    );
  });
});

describe("data kept in the browser by page code", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  /**
   * Writes code that reaches a store of the browser.
   *
   * @param name - The global that reaches the store.
   * @param owner - What the global is named through, with its point;
   *   empty for the global by itself.
   * @returns The code.
   */
  function reaching(name: string, owner = ""): string {
    return `export const kept = ${owner}${name};`;
  }

  test("is refused by each store of a browser, in the app's page and in the page code it shares", async () => {
    for (const name of STORES) {
      for (const path of [APP_PAGE_FILE, SHARED_PAGE_FILE]) {
        assert.deepEqual(
          await rulesBroken(pass, path, reaching(name)),
          ["no-restricted-globals"],
          `${path}: ${name}`,
        );
      }
    }
  });

  test("is refused by any name for the window", async () => {
    for (const name of STORES) {
      for (const owner of ["window.", "self.", "globalThis."]) {
        for (const path of [APP_PAGE_FILE, SHARED_PAGE_FILE]) {
          assert.deepEqual(
            await rulesBroken(pass, path, reaching(name, owner)),
            ["no-restricted-globals"],
            `${path}: ${owner}${name}`,
          );
        }
      }
    }
  });

  test("is refused in the page's api module, which sends requests and keeps nothing", async () => {
    for (const name of STORES) {
      for (const owner of OWNERS) {
        assert.deepEqual(
          await rulesBroken(pass, API_FILE, reaching(name, owner)),
          ["no-restricted-globals"],
          `${owner}${name}`,
        );
      }
    }
  });

  test("is kept through the page's storage module alone, where each store may be reached", async () => {
    for (const name of STORES) {
      for (const owner of OWNERS) {
        assert.deepEqual(
          await rulesBroken(pass, STORE_FILE, reaching(name, owner)),
          [],
          `${owner}${name}`,
        );
      }
    }
  });

  test("is not held against the app's server, nor against code that is no page", async () => {
    for (const path of [
      SERVER_FILE,
      "lib/http/sample.ts",
      LIB_FILE,
      TOOL_FILE,
      TEST_FILE,
    ]) {
      for (const name of STORES) {
        assert.deepEqual(
          await rulesBroken(pass, path, reaching(name)),
          [],
          `${path}: ${name}`,
        );
      }
    }
  });

  test("is not the naming of a storage's type, nor the use of a storage the caller hands in", async () => {
    for (const code of [
      "export type Kept = typeof localStorage;",
      'export function read(storage: Storage): string | null {\n  return storage.getItem("past");\n}',
      "export function storeOf(io: { localStorage: Storage }): Storage {\n  return io.localStorage;\n}",
    ]) {
      for (const path of [APP_PAGE_FILE, SHARED_PAGE_FILE]) {
        assert.deepEqual(
          await rulesBroken(pass, path, code),
          [],
          `${path}: ${code}`,
        );
      }
    }
  });

  test("leaves the storage module under the ban on requests, each way to send one", async () => {
    for (const code of [
      REQUEST,
      'void window.fetch("/api/status");',
      'void self.fetch("/api/status");',
      'void globalThis.fetch("/api/status");',
      "export const request = new XMLHttpRequest();",
      'export const socket = new WebSocket("wss://example.invalid");',
      'export const events = new EventSource("/api/events");',
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, STORE_FILE, code),
        ["no-restricted-globals"],
        code,
      );
    }
    assert.match(
      await messageOf(pass, STORE_FILE, REQUEST),
      /^Unexpected use of 'fetch'\. Reach the server through lib\/ui\/api\.ts /,
    );
  });

  test("is refused with the way to keep it: through lib/ui/browser-store.ts", async () => {
    for (const name of STORES) {
      for (const path of [APP_PAGE_FILE, API_FILE]) {
        assert.equal(
          await messageOf(pass, path, reaching(name)),
          `Unexpected use of '${name}'. Keep data in the browser through ` +
            "lib/ui/browser-store.ts: it takes the storage from the " +
            "page's entry point, and handles a storage that is full or " +
            "switched off.",
          `${path}: ${name}`,
        );
      }
    }
  });
});

describe("a line on the browser's console from page code", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  /** Each way page code would write one itself. */
  const LINES: ReadonlyArray<string> = [
    ...OWNERS.map((owner) => `${owner}console.log("read");`),
    'console.error("not read");',
    'console.debug("asked");',
    'const { warn } = console;\nwarn("slow");',
    'export const out = console;\nout.info("read");',
  ];

  test("is refused in the app's page, and in the page code it shares", async () => {
    for (const code of LINES) {
      for (const path of [APP_PAGE_FILE, SHARED_PAGE_FILE]) {
        assert.deepEqual(
          await rulesBroken(pass, path, code),
          ["no-restricted-globals"],
          `${path}: ${code}`,
        );
      }
    }
  });

  test("is refused in the page's two other doors, which log through the third", async () => {
    for (const path of [API_FILE, STORE_FILE]) {
      for (const code of LINES) {
        assert.deepEqual(
          await rulesBroken(pass, path, code),
          ["no-restricted-globals"],
          `${path}: ${code}`,
        );
      }
    }
  });

  test("is written by the page's log alone, which sends no request and stores nothing", async () => {
    for (const code of LINES) {
      assert.deepEqual(await rulesBroken(pass, LOG_FILE, code), [], code);
    }
    for (const code of [REQUEST, "export const kept = localStorage;"]) {
      assert.deepEqual(
        await rulesBroken(pass, LOG_FILE, code),
        ["no-restricted-globals"],
        code,
      );
    }
  });

  test("is not held against the app's server, nor against code that is no page", async () => {
    for (const path of [SERVER_FILE, LIB_FILE, TOOL_FILE, TEST_FILE]) {
      assert.deepEqual(
        await rulesBroken(pass, path, 'console.log("read");'),
        [],
        path,
      );
    }
  });

  test("is refused with the way to write one: through lib/ui/page-log.ts", async () => {
    assert.equal(
      await messageOf(pass, APP_PAGE_FILE, 'console.log("read");'),
      "Unexpected use of 'console'. Log through lib/ui/page-log.ts " +
        "(pageLog): it names the app in each line, which a browser's " +
        "console shows among those of every extension, and keeps web " +
        "addresses short.",
    );
  });
});
