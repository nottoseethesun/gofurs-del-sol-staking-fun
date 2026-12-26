/**
 * Tests of taking an app's port before the app is ready (`reserve` in
 * `lib/http/node-adapter.ts`): which address is taken, what answers
 * until the app is ready, and what a port that cannot be had says. Of
 * two copies of an app, only one gets past this point.
 *
 * Each server listens on a free port of 127.0.0.1, and is asked with
 * `fetch`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AddressInUseError,
  closeServer,
  reserve,
  serve,
} from "../lib/http/node-adapter.ts";
import { json } from "../lib/http/respond.ts";
import { UserError } from "../lib/user-error.ts";
import { noLog } from "./helpers/base-log.ts";
import { portOf, withServer } from "./helpers/http-listening.ts";

/** Where a test's own server listens: this machine, on a free port. */
const FREE_PORT = { host: "127.0.0.1", port: 0 };

describe("a port", () => {
  test("is taken on the address the server is given, and no other", async () => {
    const taken = await reserve(FREE_PORT, noLog());
    try {
      const address = taken.server.address();
      assert.ok(address !== null && typeof address !== "string");
      assert.equal(address.address, "127.0.0.1");
      assert.equal(address.family, "IPv4");
    } finally {
      await closeServer(taken.server);
    }
  });

  test("taken first answers that the app is starting, until the app is ready", async () => {
    const taken = await reserve(FREE_PORT, noLog());
    try {
      const url = `http://127.0.0.1:${portOf(taken.server)}/api/app`;
      const early = await fetch(url);
      assert.equal(early.status, 503);
      assert.deepEqual(await early.json(), {
        error: "This app is still starting: try again in a moment.",
      });
      taken.serve(async () => json(200, { ready: true }));
      const later = await fetch(url);
      assert.equal(later.status, 200);
      assert.deepEqual(await later.json(), { ready: true });
    } finally {
      await closeServer(taken.server);
    }
  });

  test("taken first answers as it was told to, until the app is ready", async () => {
    const taken = await reserve(FREE_PORT, noLog(), async (request) =>
      json(503, { name: "The App", path: new URL(request.url).pathname }),
    );
    try {
      const url = `http://127.0.0.1:${portOf(taken.server)}/api/app`;
      const early = await fetch(url);
      assert.equal(early.status, 503);
      assert.deepEqual(await early.json(), {
        name: "The App",
        path: "/api/app",
      });
      taken.serve(async () => json(200, { ready: true }));
      assert.deepEqual(await (await fetch(url)).json(), { ready: true });
    } finally {
      await closeServer(taken.server);
    }
  });

  test("in use is refused in one line that names the address, before anything is served", async () => {
    await withServer(
      () => async () => json(200, { first: true }),
      async ({ listen, origin }) => {
        let served = false;
        const second = serve(
          async () => {
            served = true;
            return json(200, { second: true });
          },
          listen,
          noLog(),
        );
        await assert.rejects(second, (error) => {
          assert.ok(error instanceof AddressInUseError, String(error));
          assert.ok(error instanceof UserError);
          assert.equal(error.name, "AddressInUseError");
          assert.equal(error.status, 500);
          const start = `Cannot listen on http://127.0.0.1:${listen.port}: `;
          assert.ok(error.message.startsWith(start), error.message);
          assert.match(error.message, /EADDRINUSE/);
          assert.equal(error.message.includes("\n"), false);
          return true;
        });
        const answer = await fetch(`${origin}/`);
        assert.deepEqual(await answer.json(), { first: true });
        assert.equal(served, false);
      },
    );
  });

  test("on an address that this computer does not have is refused as that, and not as one in use", async () => {
    /*- 192.0.2.1 is kept for examples, and is no computer's. */
    const elsewhere = { host: "192.0.2.1", port: 5151 };
    await assert.rejects(reserve(elsewhere, noLog()), (error) => {
      assert.ok(error instanceof UserError, String(error));
      assert.equal(error instanceof AddressInUseError, false);
      assert.match(
        error.message,
        /^Cannot listen on http:\/\/192\.0\.2\.1:5151: .*EADDRNOTAVAIL/,
      );
      return true;
    });
  });

  test("on ::1 answers a request sent to that address, when the server is set to listen there", async (t) => {
    const taken = await reserve({ host: "::1", port: 0 }, noLog()).catch(
      () => null,
    );
    if (taken === null) {
      t.skip("this machine has no ::1 address to listen on");
      return;
    }
    try {
      taken.serve(async () => json(200, { ok: true }));
      const answer = await fetch(`http://[::1]:${portOf(taken.server)}/`);
      assert.equal(answer.status, 200);
    } finally {
      await closeServer(taken.server);
    }
  });
});
