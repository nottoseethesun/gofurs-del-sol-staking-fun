/**
 * Tests of the rule that one copy of the app runs at a time
 * (`lib/launcher/one-copy.ts`): how a start finds the copy that runs, by
 * its record or by the port; that a record left behind stops no start;
 * and that of two starts at one moment one runs. What a start does that
 * finds a copy running is tested in `defer-to-copy.test.ts`, and how it
 * waits for one that is stopping in `one-copy-stopping.test.ts`.
 *
 * The record is held in memory here (`run-record.test.ts` tests the one
 * on the disk), and each address is answered by the test. The ports are
 * real ones, on 127.0.0.1, where the system must say who has one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AddressInUseError,
  closeServer,
  reserve,
} from "../lib/http/node-adapter.ts";
import { oneCopy, type RunningCopy } from "../lib/launcher/one-copy.ts";
import type { RunRecordFile } from "../lib/storage/run-record.ts";
import { UserError } from "../lib/user-error.ts";
import { levelsInto, noLog, type KeptLine } from "./helpers/base-log.ts";
import {
  APP,
  RUNS,
  asking,
  freePort,
  giveBack,
  held,
  namedAt,
  parts,
  silent,
  theApp,
} from "./helpers/launcher-place.ts";

/** That copy, as a start finds it. */
const COPY: RunningCopy = { address: "http://127.0.0.1:5050", record: RUNS };

describe("the copy that runs", () => {
  test("is none where there is no record, and nothing is asked", async () => {
    const asked: Array<string> = [];
    const place = oneCopy(parts(held(null), {}, { ask: asking({}, asked) }));
    assert.equal(await place.find(), null);
    assert.deepEqual(asked, []);
  });

  test("is the one the record names, once its address answers with the app's name", async () => {
    const asked: Array<string> = [];
    const at = "http://127.0.0.1:5050/api/app";
    const place = oneCopy(
      parts(held(RUNS), {}, { ask: asking({ [at]: theApp }, asked) }),
    );
    assert.deepEqual(await place.find(), COPY);
    assert.deepEqual(asked, [at]);
  });

  test("is asked at an IPv6 address the way a browser writes one", async () => {
    const at = "http://[::1]:5050/api/app";
    const record = { ...RUNS, host: "::1" };
    const place = oneCopy(parts(held(record), { [at]: theApp }));
    assert.deepEqual(await place.find(), {
      address: "http://[::1]:5050",
      record,
    });
  });

  test("is none when nothing listens there: a killed copy left the record", async () => {
    const file = held(RUNS);
    assert.equal(await oneCopy(parts(file)).find(), null);
    assert.notEqual(file.text, null, "the record goes once the place is taken");
  });

  test("is none when another program answers there", async () => {
    const others: ReadonlyArray<() => unknown> = [
      () => ({ name: "Another app" }),
      () => ({ error: "Not found." }),
      () => "The App",
      () => null,
      () => {
        throw new SyntaxError("no JSON");
      },
    ];
    for (const other of others) {
      const place = oneCopy(
        parts(held(RUNS), { "http://127.0.0.1:5050/api/app": other }),
      );
      assert.equal(await place.find(), null);
    }
  });

  test("that is paused stops the start, with a sentence that names its process", async () => {
    const alive = (pid: number): boolean => pid === RUNS.pid;
    const place = oneCopy(
      parts(held(RUNS), { "http://127.0.0.1:5050/api/app": silent }, { alive }),
    );
    await assert.rejects(place.find(), (error) => {
      assert.ok(error instanceof UserError);
      assert.equal(
        error.message,
        "The App runs already, as process 1234, but gives no answer at " +
          "http://127.0.0.1:5050. End that process, then start the app again.",
      );
      return true;
    });
  });

  test("is none when something gives no answer there, and its process has ended", async () => {
    const place = oneCopy(
      parts(held(RUNS), { "http://127.0.0.1:5050/api/app": silent }),
    );
    assert.equal(await place.find(), null);
  });

  test("is none when the record cannot be read", async () => {
    const file: RunRecordFile = {
      ...held(RUNS),
      read: () => {
        throw new Error("EACCES: permission denied");
      },
    };
    assert.equal(await oneCopy(parts(file)).find(), null);
  });
});

describe("the place of the copy that runs", () => {
  test("is taken with the port, and recorded until the process ends", async () => {
    const { listen, port } = await freePort();
    const file = held(null);
    try {
      const place = oneCopy(parts(file));
      assert.deepEqual(await place.take(listen, async () => port), { port });
      assert.deepEqual(file.read()?.record, {
        pid: APP.pid,
        host: "127.0.0.1",
        port: listen.port,
        since: "2026-12-26T09:00:00.000Z",
      });
      place.leave();
      assert.equal(file.text, null);
      place.leave();
    } finally {
      await closeServer(port.server);
    }
  });

  test("is not taken when a copy has the port, with its record or without", async () => {
    const first = await freePort();
    const { listen } = first;
    const mine = { ...RUNS, port: listen.port };
    const address = `http://127.0.0.1:${listen.port}`;
    try {
      for (const [there, record] of [
        [mine, mine],
        [null, null],
        [RUNS, null],
      ] as const) {
        const file = held(there);
        const place = oneCopy(parts(file, { [namedAt(listen)]: theApp }));
        const before = file.text;
        assert.deepEqual(
          await place.take(listen, () => reserve(listen, noLog())),
          { other: { address, record } },
        );
        place.leave();
        assert.equal(file.text, before, "that copy's record is left alone");
      }
    } finally {
      await closeServer(first.port.server);
    }
  });

  test("is not taken when another program has the port, and the start says so", async () => {
    const { listen, port } = await freePort();
    try {
      for (const other of [() => ({ name: "Another app" }), silent]) {
        const file = held(null);
        const place = oneCopy(parts(file, { [namedAt(listen)]: other }));
        await assert.rejects(
          place.take(listen, () => reserve(listen, noLog())),
          AddressInUseError,
        );
        assert.equal(file.text, null);
      }
    } finally {
      await closeServer(port.server);
    }
  });

  test("is not taken when the port cannot be had for another reason", async () => {
    const asked: Array<string> = [];
    const refused = new UserError("Cannot listen on http://[::1]:4747.", 500);
    const place = oneCopy(parts(held(null), {}, { ask: asking({}, asked) }));
    await assert.rejects(
      place.take({ host: "::1", port: 4747 }, async () => {
        throw refused;
      }),
      refused,
    );
    assert.deepEqual(asked, []);
  });

  test("is taken over from a killed copy, whichever port that one had", async () => {
    const { listen, port } = await freePort();
    try {
      for (const left of [RUNS, { ...RUNS, port: listen.port }]) {
        const file = held(left);
        const place = oneCopy(parts(file));
        assert.deepEqual(await place.take(listen, async () => port), { port });
        assert.equal(file.read()?.record?.pid, APP.pid);
      }
    } finally {
      await closeServer(port.server);
    }
  });

  test("goes to the copy that recorded itself meanwhile, and the port is given back", async () => {
    const { listen, port } = await freePort();
    const file = held(RUNS);
    const place = oneCopy(
      parts(file, { "http://127.0.0.1:5050/api/app": theApp }),
    );
    try {
      assert.deepEqual(await place.take(listen, async () => port), {
        other: COPY,
      });
      assert.equal(port.server.listening, false);
      place.leave();
      assert.deepEqual(file.read()?.record, RUNS);
    } finally {
      await giveBack(port);
    }
  });

  test("is not taken beside a copy that recorded itself meanwhile and was then paused", async () => {
    const { listen, port } = await freePort();
    const place = oneCopy(
      parts(
        held(RUNS),
        { "http://127.0.0.1:5050/api/app": silent },
        { alive: () => true },
      ),
    );
    try {
      await assert.rejects(
        place.take(listen, async () => port),
        /^UserError: The App runs already, as process 1234, but gives no answer/,
      );
      assert.equal(port.server.listening, false);
    } finally {
      await giveBack(port);
    }
  });

  test("waits for a record that another start is writing at that moment", async () => {
    const { listen, port } = await freePort();
    const file = held(null);
    file.text = "";
    const place = oneCopy(
      parts(file, { "http://127.0.0.1:5050/api/app": theApp }),
    );
    try {
      const taking = place.take(listen, async () => port);
      setTimeout(() => {
        file.text = `${JSON.stringify(RUNS)}\n`;
      }, 20);
      assert.deepEqual(await taking, { other: COPY });
      assert.equal(port.server.listening, false);
    } finally {
      await giveBack(port);
    }
  });

  test("is taken over from a record that stays damaged", async () => {
    const { listen, port } = await freePort();
    const file = held(null);
    file.text = '{"pid":12';
    try {
      const place = oneCopy(parts(file));
      assert.deepEqual(await place.take(listen, async () => port), { port });
      assert.equal(file.read()?.record?.pid, APP.pid);
    } finally {
      await closeServer(port.server);
    }
  });

  test("is taken without a record that cannot be kept, with one warning", async () => {
    const { listen, port } = await freePort();
    const cannot = (): never => {
      throw new Error("EROFS: read-only file system");
    };
    const files: ReadonlyArray<readonly [RunRecordFile, string]> = [
      [{ ...held(null), create: cannot }, "EROFS: read-only file system"],
      [{ ...held(null), create: () => null }, "something keeps changing it"],
    ];
    try {
      for (const [file, why] of files) {
        const lines: Array<KeptLine> = [];
        const place = oneCopy(parts(file, {}, { log: levelsInto(lines) }));
        assert.deepEqual(await place.take(listen, async () => port), { port });
        place.leave();
        assert.deepEqual(lines, [
          {
            level: "warn",
            line:
              "[app] the record of the copy that runs, " +
              `/home/me/data/running.json, cannot be kept: ${why}. The app ` +
              "goes on without it. A second copy that is given another port " +
              "would not find this one.",
          },
        ]);
      }
    } finally {
      await closeServer(port.server);
    }
  });

  test("is left with a warning when the record cannot be removed", async () => {
    const { listen, port } = await freePort();
    const lines: Array<KeptLine> = [];
    const file: RunRecordFile = {
      ...held(null),
      remove: () => {
        throw new Error("EACCES: permission denied");
      },
    };
    try {
      const place = oneCopy(parts(file, {}, { log: levelsInto(lines) }));
      await place.take(listen, async () => port);
      place.leave();
      assert.deepEqual(lines, [
        {
          level: "warn",
          line:
            "[app] the record /home/me/data/running.json could not be " +
            "removed: EACCES: permission denied",
        },
      ]);
    } finally {
      await closeServer(port.server);
    }
  });
});

describe("two starts at one moment", () => {
  /*- Both asked for a record before either made one. The ports and the
      questions are real ones here. */
  test("on one port: one runs, and the other finds it", async () => {
    const { listen, port } = await freePort();
    try {
      const file = held(null);
      const real = parts(file, {}, { ask: fetch });
      const [first, second] = [oneCopy(real), oneCopy(real)];
      const [taken, found] = await Promise.all([
        first.take(listen, async () => port),
        second.take(listen, () => reserve(listen, noLog())),
      ]);
      assert.deepEqual(taken, { port });
      assert.ok("other" in found);
      assert.equal(found.other.address, `http://127.0.0.1:${listen.port}`);
    } finally {
      await closeServer(port.server);
    }
  });

  test("on two ports: one runs, and the other gives its port back", async () => {
    const ports = [await freePort(), await freePort()] as const;
    /*- A killed copy left its record, which both of them find. */
    const file = held({ ...RUNS, port: 1 });
    const real = parts(file, {}, { ask: fetch });
    const taken = await Promise.all(
      ports.map(({ listen, port }) =>
        oneCopy(real).take(listen, async () => port),
      ),
    );
    const open = ports.filter(({ port }) => port.server.listening);
    const [one] = open;
    try {
      assert.equal(open.length, 1);
      assert.equal(taken.filter((result) => "port" in result).length, 1);
      assert.equal(file.read()?.record?.port, one?.listen.port);
      const other = taken.find((result) => "other" in result);
      assert.ok(other !== undefined && "other" in other);
      assert.deepEqual(other.other.record, file.read()?.record);
    } finally {
      for (const { port } of open) {
        await closeServer(port.server);
      }
    }
  });
});
