/**
 * Tests of the rpc decider (`lib/rpc/rpc-decider.ts`) made as an app
 * makes it: over HTTP, on the system's clock, with no seam of a test.
 * A JSON-RPC server of the test's own answers it, on a loopback port
 * the system picks. The endpoint's URL carries a key, which no log line
 * and no status may hold.
 *
 * @module
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, test } from "node:test";
import { createRpcDecider } from "../lib/rpc/rpc-decider.ts";
import { logInto, noLog } from "./helpers/base-log.ts";
import {
  UNLIMITED,
  anAccount,
  assertNoKeys,
  genesisHash,
  settingsOver,
} from "./helpers/rpc-fakes.ts";

/** What the test's server answers each method, before it is JSON. */
const ANSWERS: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ["getHealth", "ok"],
  ["getSlot", 90],
  ["getBalance", { context: { slot: 100 }, value: 5 }],
]);

/**
 * Reads a request's body.
 *
 * @param request - The request.
 * @returns Its text.
 */
async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Array<Buffer> = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Runs a test against a healthy node of its own. The server is closed
 * when the test ends, passed or failed.
 *
 * @param run - The test: given the node's URL, with a key in it, and
 *   each method the node was asked, in order.
 */
async function withNode(
  run: (url: string, asked: ReadonlyArray<string>) => Promise<void>,
): Promise<void> {
  const asked: Array<string> = [];
  const server = createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const { id, method } = JSON.parse(body) as {
        readonly id: unknown;
        readonly method: string;
      };
      asked.push(method);
      const result =
        method === "getGenesisHash" ? genesisHash() : ANSWERS.get(method);
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ jsonrpc: "2.0", id, result: result ?? null }));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}/v1/key-local`, asked);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
}

describe("createRpcDecider: over HTTP, on the system's clock", () => {
  test("names its first endpoint before it has started, and says that none is checked", () => {
    const decider = createRpcDecider({
      settings: settingsOver(
        ["first", "second"].map((name) => ({
          name,
          url: `http://127.0.0.1:9/v1/key-${name}`,
          limits: UNLIMITED,
          unservedMethods: new Set<string>(),
        })),
      ),
      genesisHash: genesisHash(),
      log: noLog(),
    });
    assert.deepEqual(decider.status(), {
      network: "test-net",
      current: "first",
      holdRemainingMs: 0,
      endpoints: [
        { name: "first", primary: true, state: "unchecked", why: null },
        { name: "second", primary: false, state: "unchecked", why: null },
      ],
    });
    assert.equal(decider.slotFloor(), 0n);
  });

  test("starts on a healthy node, and answers a request through it", async () => {
    await withNode(async (url, asked) => {
      const lines: Array<string> = [];
      const decider = createRpcDecider({
        settings: settingsOver([
          {
            name: "local",
            url,
            limits: UNLIMITED,
            unservedMethods: new Set<string>(),
          },
        ]),
        genesisHash: genesisHash(),
        log: logInto(lines),
      });
      await decider.start();
      const { value } = await decider.rpc.getBalance(anAccount()).send();
      decider.stopWaiting();
      assert.equal(value, 5n);
      assert.equal(decider.slotFloor(), 100n);
      assert.deepEqual(asked, [
        "getGenesisHash",
        "getHealth",
        "getSlot",
        "getBalance",
      ]);
      assert.deepEqual(lines, [
        "[rpc] local: healthy, slot 90",
        "[rpc] using local",
        "[rpc] stopped waiting: no more holds or retries",
      ]);
      assert.ok(!JSON.stringify(decider.status()).includes("key-"));
      assertNoKeys(lines);
    });
  });
});
