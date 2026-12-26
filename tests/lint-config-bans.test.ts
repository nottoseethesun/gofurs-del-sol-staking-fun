/**
 * Tests of the bans in ESLint's main pass (`eslint.config.ts`,
 * `npm run lint:js`), and of where each holds: a request sent by page
 * code, data kept in the browser by page code, an HTML string written
 * into a page, a lazy import, an assignment to `window`,
 * `Math.random()`, an rpc built outside the rpc decider, and a class or
 * an id that starts with a digit. Each test lints a few lines as if
 * they were a file at a path. So a ban is shown to hold where it
 * should, and nowhere else. Each ban's message says what to do instead.
 *
 * @module
 */
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ESLint } from "eslint";
import { passOf, reportsOf, rulesBroken } from "./helpers/scripts-lint.ts";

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

/** Code that names a class starting with a digit. */
const DIGIT_FIRST =
  'export function mark(row: HTMLElement): void {\n  row.classList.add("9a");\n}';

/** Code that builds a kit rpc. */
const BUILDS_RPC =
  'import { createSolanaRpc } from "@solana/kit";\nexport const made = createSolanaRpc;';

/**
 * Lints code, and reads the one message it must get.
 *
 * @param pass - The pass's linter.
 * @param path - Where the code would be, from the root.
 * @param code - TypeScript source.
 * @returns The message of its one report.
 */
async function messageOf(
  pass: ESLint,
  path: string,
  code: string,
): Promise<string> {
  const [report, ...rest] = await reportsOf(pass, path, code);
  assert.deepEqual(rest, [], code);
  assert.equal(report?.error, true, code);
  return report?.message ?? "";
}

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

describe("an HTML string written into a page", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  /**
   * Writes a function that draws with one statement. It is handed
   * everything a statement of these tests names.
   *
   * @param write - The statement.
   * @returns The function's source.
   */
  function drawing(write: string): string {
    const head =
      "export function draw(\n  el: HTMLElement,\n" +
      "  frame: HTMLIFrameElement,\n  range: Range,\n" +
      "  parser: DOMParser,\n  text: string,\n): void {";
    return `${head}\n  ${write}\n}`;
  }

  test("is refused however the sink is named, in page code and in a test", async () => {
    for (const write of [
      "el.innerHTML = text;",
      'el["innerHTML"] = text;',
      "el.outerHTML = text;",
      'el["outerHTML"] = text;',
      "el.innerHTML += text;",
      'el.insertAdjacentHTML("beforeend", text);',
      'el["insertAdjacentHTML"]("beforeend", text);',
      "document.write(text);",
      "document.writeln(text);",
      "frame.srcdoc = text;",
      'frame["srcdoc"] = text;',
      "el.setHTML(text);",
      "el.setHTMLUnsafe(text);",
      'el["setHTMLUnsafe"](text);',
      "Document.parseHTML(text);",
      "Document.parseHTMLUnsafe(text);",
      "range.createContextualFragment(text);",
      'parser.parseFromString(text, "text/html");',
      'parser["parseFromString"](text, "text/html");',
    ]) {
      for (const path of [SHARED_PAGE_FILE, APP_PAGE_FILE, TEST_FILE]) {
        assert.deepEqual(
          await rulesBroken(pass, path, drawing(write)),
          ["no-restricted-syntax"],
          `${path}: ${write}`,
        );
      }
    }
  });

  test("is not text that is never parsed as HTML, nor a read of the page's markup", async () => {
    for (const write of [
      "el.textContent = text;",
      "el.append(text);",
      'el.setAttribute("title", text);',
      "el.title = el.innerHTML + text;",
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, SHARED_PAGE_FILE, drawing(write)),
        [],
        write,
      );
    }
  });

  test("is refused with the way to draw: a template filled with textContent", async () => {
    assert.equal(
      await messageOf(pass, APP_PAGE_FILE, drawing("el.innerHTML = text;")),
      "Do not write HTML strings into the page: clone a <template> from " +
        "the page's own markup (lib/ui/template.ts), and fill it with " +
        "textContent, which never parses markup.",
    );
  });
});

describe("the bans that hold in every file", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("refuse a module loaded lazily, in a page, a server, a tool and a test", async () => {
    const code =
      "export async function load(): Promise<unknown> {\n" +
      '  return import("node:fs");\n}';
    for (const path of [
      SHARED_PAGE_FILE,
      LIB_FILE,
      SERVER_FILE,
      TOOL_FILE,
      TEST_FILE,
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, path, code),
        ["no-restricted-syntax"],
        path,
      );
    }
    assert.equal(
      await messageOf(pass, LIB_FILE, code),
      "Import at the top of the module: import() hides the dependency " +
        "from every reader, and from every tool that walks the imports.",
    );
  });

  test("pass an import at the top of a module", async () => {
    const code =
      'import { readFile } from "node:fs/promises";\n' +
      "export const read = readFile;";
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), []);
  });

  test("refuse an assignment to window, in page code and in a test", async () => {
    const code = "window.gofursStakes = [];";
    for (const path of [SHARED_PAGE_FILE, APP_PAGE_FILE, TEST_FILE]) {
      assert.deepEqual(
        await rulesBroken(pass, path, code),
        ["no-restricted-syntax"],
        path,
      );
    }
    assert.equal(
      await messageOf(pass, APP_PAGE_FILE, code),
      "Do not assign to window — use module exports or top-level " +
        "declarations.",
    );
    assert.deepEqual(
      await rulesBroken(
        pass,
        APP_PAGE_FILE,
        "export const width = window.innerWidth;",
      ),
      [],
    );
  });

  test("refuse Math.random() in the app's code, its page and its tools", async () => {
    const code = "export const pick = Math.random();";
    for (const path of [
      LIB_FILE,
      SHARED_PAGE_FILE,
      APP_PAGE_FILE,
      SERVER_FILE,
      TOOL_FILE,
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, path, code),
        ["no-restricted-syntax"],
        path,
      );
    }
    assert.equal(
      await messageOf(pass, LIB_FILE, code),
      "Use crypto.getRandomValues() or @solana/codecs randomness " +
        "primitives — Math.random() is not cryptographically secure.",
    );
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        "export const whole = Math.floor(1.5);",
      ),
      [],
    );
  });
});

describe("an rpc built outside the rpc decider", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("is refused in the chain's code, a server, a page, a tool and a test", async () => {
    for (const path of [
      LIB_FILE,
      "lib/rpc/pacing.ts",
      SERVER_FILE,
      APP_PAGE_FILE,
      TOOL_FILE,
      TEST_FILE,
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, path, BUILDS_RPC),
        ["no-restricted-imports"],
        path,
      );
    }
  });

  test("is built in the decider's own two files alone", async () => {
    for (const path of [
      "lib/rpc/rpc-decider.ts",
      "lib/rpc/endpoint-transport.ts",
    ]) {
      assert.deepEqual(await rulesBroken(pass, path, BUILDS_RPC), [], path);
    }
  });

  test("is refused by each of kit's factories of an rpc, a transport and a subscription", async () => {
    for (const name of [
      "createSolanaRpc",
      "createSolanaRpcFromTransport",
      "createDefaultRpcTransport",
      "createRpc",
      "createSolanaRpcSubscriptions",
      "createSolanaRpcSubscriptions_UNSTABLE",
      "createSolanaRpcSubscriptionsFromTransport",
      "createDefaultRpcSubscriptionsTransport",
      "createDefaultRpcSubscriptionsChannelCreator",
      "createDefaultSolanaRpcSubscriptionsChannelCreator",
      "createRpcSubscriptionsTransportFromChannelCreator",
      "createSubscriptionRpc",
    ]) {
      const code = `import { ${name} } from "@solana/kit";\nexport const made = ${name};`;
      assert.deepEqual(
        await rulesBroken(pass, LIB_FILE, code),
        ["no-restricted-imports"],
        name,
      );
    }
  });

  test("is refused when it is exported straight on, or taken with all of kit", async () => {
    for (const code of [
      'export { createSolanaRpc } from "@solana/kit";',
      'import * as kit from "@solana/kit";\nexport const made = kit;',
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, LIB_FILE, code),
        ["no-restricted-imports"],
        code,
      );
    }
  });

  test("is refused by each package kit builds one from, and by the older library", async () => {
    for (const name of [
      "@solana/rpc",
      "@solana/rpc-spec",
      "@solana/rpc-transport-http",
      "@solana/rpc-subscriptions",
      "@solana/rpc-subscriptions-spec",
      "@solana/rpc-subscriptions-channel-websocket",
      "@solana/web3.js",
      "@solana/web3-compat",
    ]) {
      const code = `import * as made from "${name}";\nexport { made };`;
      const broken = await rulesBroken(pass, LIB_FILE, code);
      assert.ok(broken.includes("no-restricted-imports"), name);
    }
  });

  test("is not what kit offers besides: an address, a codec, a transaction", async () => {
    const code =
      'import { address, getBase58Decoder, pipe } from "@solana/kit";\n' +
      "export const kept = [address, getBase58Decoder, pipe];";
    for (const path of [LIB_FILE, SERVER_FILE, TEST_FILE]) {
      assert.deepEqual(await rulesBroken(pass, path, code), [], path);
    }
  });

  test("is refused with the way to reach the chain: through the rpc decider", async () => {
    assert.equal(
      await messageOf(pass, LIB_FILE, BUILDS_RPC),
      "'createSolanaRpc' import from '@solana/kit' is restricted. Reach " +
        "the chain through the rpc decider (lib/rpc/rpc-decider.ts): its " +
        "rpc, or connectChain in lib/chain/chain-client.ts. An RPC built " +
        "anywhere else skips failover, pacing and the hold.",
    );
  });
});

describe("a class or an id that starts with a digit", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("is refused in the app's page, and in the page code it shares", async () => {
    for (const path of [SHARED_PAGE_FILE, APP_PAGE_FILE, API_FILE]) {
      assert.deepEqual(
        await rulesBroken(pass, path, DIGIT_FIRST),
        ["gofurs-del-sol/no-digit-first-css-identifier"],
        path,
      );
    }
  });

  test("is not looked for in code that is no page", async () => {
    for (const path of [
      SERVER_FILE,
      "lib/http/sample.ts",
      TOOL_FILE,
      TEST_FILE,
    ]) {
      assert.deepEqual(await rulesBroken(pass, path, DIGIT_FIRST), [], path);
    }
  });
});
