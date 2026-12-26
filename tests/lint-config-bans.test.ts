/**
 * Tests of the bans in ESLint's main pass (`eslint.config.ts`,
 * `npm run lint:js`), and of where each holds: an HTML string written
 * into a page, a lazy import, an assignment to `window`,
 * `Math.random()`, an rpc built outside the rpc decider, and a class or
 * an id that starts with a digit. Each test lints a few lines as if
 * they were a file at a path. So a ban is shown to hold where it
 * should, and nowhere else. Each ban's message says what to do instead.
 *
 * What page code may reach through one module alone is tested in
 * `lint-page-doors.test.ts`.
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

/** A module of page code. */
const API_FILE = "lib/ui/api.ts";

/** Code that names a class starting with a digit. */
const DIGIT_FIRST =
  'export function mark(row: HTMLElement): void {\n  row.classList.add("9a");\n}';

/** Code that builds a kit rpc. */
const BUILDS_RPC =
  'import { createSolanaRpc } from "@solana/kit";\nexport const made = createSolanaRpc;';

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
      "lib/rpc/endpoint-transport.ts",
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

  test("is built in the decider's own file alone", async () => {
    assert.deepEqual(
      await rulesBroken(pass, "lib/rpc/rpc-decider.ts", BUILDS_RPC),
      [],
    );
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
