/**
 * Tests of what the app's desktop icon starts
 * (`lib/desktop-icon/starts.ts`): the installed app's own command, or a
 * checkout's, each by whole paths and with the option that opens the
 * page. They also pin which path Node is started by, so that an update
 * of Node does not leave the icon without one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CHECKOUT_NAME,
  checkoutStart,
  installedStart,
  lastingNode,
} from "../lib/desktop-icon/starts.ts";

/** Node's path, in the tests. */
const NODE = "/usr/bin/node";

describe("what the icon starts", () => {
  test("is the installed app's built command, and the page is opened", () => {
    assert.deepEqual(installedStart(NODE, "/usr/lib/node_modules/app"), {
      name: "Gofurs del Sol Staking Fun",
      command: [
        NODE,
        "/usr/lib/node_modules/app/app/staking/dist/launcher.js",
        "--open",
      ],
    });
  });

  test("is a checkout's own code, run through tsx, under a name of its own", () => {
    const loader = "file:///home/a/checkout/node_modules/tsx/dist/loader.mjs";
    assert.deepEqual(checkoutStart(NODE, "/home/a/checkout", loader), {
      name: "Gofurs del Sol Staking Fun (checkout)",
      command: [
        NODE,
        "--import",
        loader,
        "/home/a/checkout/app/staking/launcher/index.ts",
        "--open",
      ],
    });
    assert.equal(CHECKOUT_NAME, "Gofurs del Sol Staking Fun (checkout)");
  });
});

describe("the path Node is started by", () => {
  /** Where Homebrew keeps one version of Node. */
  const RUNNING = "/opt/homebrew/Cellar/node/26.15.1/bin/node";

  /** Homebrew's link to the version in use. */
  const LINK = "/opt/homebrew/bin/node";

  test("is the link beside npm's global commands, when it leads to the Node that runs", async () => {
    const asked: Array<string> = [];
    const node = await lastingNode(RUNNING, "/opt/homebrew", (path) => {
      asked.push(path);
      return Promise.resolve(RUNNING);
    });
    assert.equal(node, LINK);
    assert.deepEqual(asked, [LINK]);
  });

  test("is the running Node's own, when the link leads to another or is not there", async () => {
    for (const leadsTo of ["/opt/homebrew/Cellar/node/25.1.0/bin/node", null]) {
      assert.equal(
        await lastingNode(RUNNING, "/opt/homebrew", () =>
          Promise.resolve(leadsTo),
        ),
        RUNNING,
        String(leadsTo),
      );
    }
  });

  test("is the running Node's own, when npm did not say where its global folder is", async () => {
    assert.equal(
      await lastingNode(RUNNING, undefined, () =>
        assert.fail("nothing is to be looked up"),
      ),
      RUNNING,
    );
  });
});
