/**
 * Tests that what a person set in the app goes along with each request
 * of the page whose answer goes by it.
 *
 * The server keeps nothing that a person set. So a request that leaves
 * it out is answered by the initial settings, and nothing says so: the
 * person's own order of the rpc endpoints, or their list of history
 * providers, would be passed over in silence.
 *
 * Most of the page's modules cannot run here, for there is no browser.
 * So this test reads their code, and finds each request that the page
 * sends its server, with what goes along. How the server takes it is
 * tested in `own-settings.test.ts`, and how it answers by it in
 * `service-own-settings.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import ts from "typescript";
import { docsFilesIn } from "./helpers/docs-files.ts";
import { PAGE_FOLDER } from "./helpers/page-built.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** What of a person's settings a request brings along. */
type Along = "all of it" | "the order of the endpoints" | "nothing";

/** What each function of the settings puts into a body. */
const PUTS: ReadonlyMap<string, Along> = new Map([
  ["along", "all of it"],
  ["orderAlong", "the order of the endpoints"],
]);

/**
 * Each request that the page sends its server with a body: the module,
 * the path as its code names it, and what goes along.
 */
const REQUESTS: ReadonlyArray<readonly [string, string, Along]> = [
  ["calendar-download.ts", "API_PATHS.calendar", "all of it"],
  ["history-loader.ts", "API_PATHS.historyProgress", "all of it"],
  ["history-loader.ts", "API_PATHS.history", "all of it"],
  ["kept-past.ts", "API_PATHS.handKept", "all of it"],
  ["main.ts", "API_PATHS.overview", "all of it"],
  ["provider-changes.ts", "API_PATHS.providers", "all of it"],
  /*- A change of the list: a provider added or removed, a key, a move. */
  ["provider-changes.ts", "asked.path", "all of it"],
  ["rpc-dialog.ts", "API_PATHS.rpc", "the order of the endpoints"],
  ["stake-form.ts", "API_PATHS.preview", "the order of the endpoints"],
  ["stats-panel.ts", "API_PATHS.stats", "all of it"],
  ["stats-panel.ts", "API_PATHS.activity", "all of it"],
  /*- The person turned the transaction down: nothing is asked. */
  ["tx-flow.ts", "txPath(API_PATHS.declined, id)", "nothing"],
  ["tx-flow.ts", "txPath(API_PATHS.signed, id)", "the order of the endpoints"],
  /*- A stake, a claim or an unstake to prepare. */
  ["tx-flow.ts", "path", "the order of the endpoints"],
];

/**
 * Finds the function that a piece of code is written in.
 *
 * @param node - The piece.
 * @returns The nearest function around it.
 */
function functionAround(node: ts.Node): ts.Node {
  let at = node.parent;
  while (!ts.isFunctionLike(at) && !ts.isSourceFile(at)) {
    at = at.parent;
  }
  return at;
}

/**
 * Finds every call in a piece of code.
 *
 * @param root - The piece.
 * @returns Each call, in the order written.
 */
function callsIn(root: ts.Node): Array<ts.CallExpression> {
  const found: Array<ts.CallExpression> = [];
  const look = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      found.push(node);
    }
    ts.forEachChild(node, look);
  };
  look(root);
  return found;
}

/**
 * Tells what of a person's settings a function puts into its request.
 *
 * @param code - The function that sends it.
 * @returns What it asks the settings for.
 */
function alongIn(code: ts.Node): Along {
  for (const { expression } of callsIn(code)) {
    const put = ts.isPropertyAccessExpression(expression)
      ? PUTS.get(expression.name.text)
      : undefined;
    if (put !== undefined) {
      return put;
    }
  }
  return "nothing";
}

/**
 * Reads the requests with a body that a module of the page sends.
 *
 * @param file - The module's file, from the repository's root.
 * @returns Each request, as in {@link REQUESTS}.
 */
function requestsOf(file: string): Array<readonly [string, string, Along]> {
  const source = ts.createSourceFile(
    file,
    repositoryText(file),
    ts.ScriptTarget.Latest,
    true,
  );
  return callsIn(source)
    .filter(({ expression }) => expression.getText() === "postJson")
    .map((call) => [
      file.slice(PAGE_FOLDER.length + 1),
      call.arguments[0]?.getText() ?? "",
      alongIn(functionAround(call)),
    ]);
}

describe("what a person set", () => {
  test("goes along with each request of the page whose answer goes by it", () => {
    assert.deepEqual(
      docsFilesIn(PAGE_FOLDER, ".ts").flatMap(requestsOf),
      REQUESTS,
    );
  });
});
