/**
 * Tests of the install test itself (`scripts/test-install/`): that each
 * way to install the app gets a new container of its own, which is
 * deleted whatever happens; that the README's own commands are typed
 * there, in the right folders; that this copy of the app stands in for
 * the one npm and GitHub hand out; and that a stop is heeded.
 *
 * The computer is a stand-in (`helpers/install-fakes.ts`). So no test
 * needs LXD or the internet. What makes the install test fail is in
 * `install-faults.test.ts`.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { containerFor, WAYS } from "../scripts/test-install/cli.ts";
import { testWays } from "../scripts/test-install/scenario.ts";
import { ended, fakeComputer, subject } from "./helpers/install-fakes.ts";

/** The two containers. */
const NPM = containerFor("npm");
const GIT = containerFor("git");

/** Where git finds this copy in its container. */
const REPOSITORY = "/var/tmp/gofurs-del-sol-staking-fun";

/** The icon's two files, as they are deleted before the update. */
const NO_ICON =
  'rm "$HOME/Desktop/Gofurs del Sol Staking Fun.desktop"\n' +
  'rm "$HOME/.local/share/applications/Gofurs del Sol Staking Fun.desktop"';

/**
 * Writes what opens an icon, and what opens it once more.
 *
 * @param name - The icon's name.
 * @returns The two texts.
 */
function openings(name: string): readonly [string, string] {
  const file = `"$HOME/Desktop/${name}.desktop"`;
  return [
    `gio launch ${file}\nsleep infinity`,
    `eval "$(sed -n 's/^Exec=//p' ${file})"`,
  ];
}

describe("the install test", () => {
  test("gives each way a new container of its own, and deletes both", async () => {
    const computer = fakeComputer();
    assert.equal(await testWays(WAYS, {}, subject(), computer.tools), true);
    assert.deepEqual(
      computer.events.filter((event) => !event.startsWith("terminal")),
      [
        `deleted ${NPM}`,
        `launched ${NPM}`,
        "served gofurs-del-sol-staking-fun as http://127.0.0.1:4873",
        "serving ended",
        `deleted ${NPM}`,
        `deleted ${GIT}`,
        `launched ${GIT}`,
        `copied to ${GIT}:${REPOSITORY}`,
        `deleted ${GIT}`,
      ],
    );
    assert.notEqual(NPM, GIT);
    assert.deepEqual(
      new Set(computer.typed.map(({ container }) => container)),
      new Set([NPM, GIT]),
    );
    assert.equal(
      computer.lines.at(-1)?.line,
      "[test-install] the app installs and works: npm, git",
    );
    assert.deepEqual(
      computer.lines.filter(({ level }) => level !== "info"),
      [],
    );
  });

  test("types the README's own commands to install from npm, each whole", async () => {
    const computer = fakeComputer();
    const { commands } = subject();
    assert.equal(await testWays(["npm"], {}, subject(), computer.tools), true);
    const [open, again] = openings("Gofurs del Sol Staking Fun");
    assert.deepEqual(
      computer.typed.map(({ text }) => text),
      [
        commands.prerequisites,
        commands.check,
        'mkdir "$HOME/Desktop"',
        commands.npm.install,
        commands.npm.start,
        commands.npm.start,
        `${commands.npm.start} --port 5050`,
        open,
        again,
        NO_ICON,
        commands.npm.update,
        commands.npm.uninstall,
      ],
    );
    assert.deepEqual(
      new Set(computer.typed.map(({ folder }) => folder)),
      new Set(["/home/ubuntu"]),
    );
  });

  test("types the README's own commands to install from source, and in the app's folder from there on", async () => {
    const computer = fakeComputer();
    const { commands } = subject();
    assert.equal(await testWays(["git"], {}, subject(), computer.tools), true);
    const app = "/home/ubuntu/gofurs-del-sol-staking-fun";
    const [open, again] = openings("Gofurs del Sol Staking Fun (checkout)");
    assert.deepEqual(
      computer.typed.map(({ folder, text }) => [folder, text]),
      [
        ["/home/ubuntu", commands.prerequisites],
        ["/home/ubuntu", commands.check],
        [
          "/home/ubuntu",
          `git config --global url.${REPOSITORY}.insteadOf ` +
            "https://github.com/nottoseethesun/gofurs-del-sol-staking-fun.git",
        ],
        ["/home/ubuntu", 'mkdir "$HOME/Desktop"'],
        ["/home/ubuntu", commands.git.install],
        [app, commands.git.start],
        [app, commands.git.start],
        [app, `${commands.git.start} -- --port 5050`],
        [app, commands.git.icon],
        ["/home/ubuntu", open],
        ["/home/ubuntu", again],
        [app, commands.git.update],
      ],
    );
  });

  test("leads npm to this copy, by a device of the container's and npm's own setting", async () => {
    const computer = fakeComputer();
    await testWays(["npm"], {}, subject(), computer.tools);
    assert.deepEqual(computer.setUp.slice(0, 2), [
      `config device add ${NPM} registry proxy ` +
        "listen=tcp:127.0.0.1:4873 connect=tcp:127.0.0.1:50123 bind=instance",
      "npm config set registry http://127.0.0.1:4873/ --location=global",
    ]);
  });

  test("puts nothing in the place of what npm and GitHub hand out with --published, and takes any version of it", async () => {
    const computer = fakeComputer();
    const { commands, expected } = subject();
    assert.equal(
      await testWays(
        WAYS,
        { published: true },
        { commands, expected: { ...expected, version: null } },
        computer.tools,
      ),
      true,
    );
    assert.deepEqual(
      computer.events.filter((event) => /^(?:served|copied)/.test(event)),
      [],
    );
    assert.deepEqual(
      computer.typed.filter(({ text }) => text.startsWith("git config")),
      [],
    );
    assert.deepEqual(
      computer.setUp.filter((line) => line.includes("registry")),
      [],
    );
  });

  test("keeps the containers with --keep, and says how to open and to delete each", async () => {
    const computer = fakeComputer();
    await testWays(WAYS, { keep: true }, subject(), computer.tools);
    const ends = computer.events.filter((event) =>
      /^(?:deleted|launched) /.test(event),
    );
    assert.deepEqual(ends, [
      `deleted ${NPM}`,
      `launched ${NPM}`,
      `deleted ${GIT}`,
      `launched ${GIT}`,
    ]);
    for (const container of [NPM, GIT]) {
      assert.ok(
        computer.lines.some(
          ({ line }) =>
            line.includes(`lxc exec ${container} -- su --login ubuntu`) &&
            line.includes(`lxc delete --force ${container}`),
        ),
        container,
      );
    }
  });

  test("fails when a container could not be deleted, and says how to do it by hand", async () => {
    const computer = fakeComputer({ removed: ended("no such disk", 1) });
    assert.equal(await testWays(["npm"], {}, subject(), computer.tools), false);
    const errors = computer.lines.filter(({ level }) => level === "error");
    assert.equal(errors.length, 2);
    assert.match(
      errors[0]?.line ?? "",
      /could not be deleted, so delete it by "lxc delete --force gofurs-del-sol-install-test-npm": no such disk$/,
    );
    assert.equal(errors[1]?.line, "[test-install] FAILED: npm");
  });

  test("tells of a container that another run left, before it makes its own", async () => {
    const told =
      "[test-install] npm:   one of that name was there from another run, and is deleted";
    for (const leftBefore of [true, false]) {
      const computer = fakeComputer({ leftBefore });
      await testWays(["npm"], {}, subject(), computer.tools);
      assert.equal(
        computer.lines.some(({ line }) => line === told),
        leftBefore,
      );
      assert.deepEqual(computer.events.slice(0, 2), [
        `deleted ${NPM}`,
        `launched ${NPM}`,
      ]);
    }
  });

  test("ends the serving of the package also when LXD refuses the device, or npm the setting", async () => {
    for (const refused of ["config device add", "npm config set"]) {
      const computer = fakeComputer({
        setUpEnds: (command) =>
          command.startsWith(refused) ? ended("refused", 1) : undefined,
      });
      const passed = await testWays(["npm"], {}, subject(), computer.tools);
      assert.equal(passed, false, refused);
      assert.deepEqual(
        computer.events.slice(-2),
        ["serving ended", `deleted ${NPM}`],
        refused,
      );
    }
  });
});

describe("a stop of the install test", () => {
  test("begins no step after it, deletes the container, and calls nothing a failure", async () => {
    let asked = false;
    const computer = fakeComputer({
      stopAsked: () => asked,
      answer: (text) => {
        asked ||= text.startsWith("sudo npm install");
        return asked ? { status: 130 } : undefined;
      },
    });
    assert.equal(await testWays(WAYS, {}, subject(), computer.tools), false);
    assert.match(computer.typed.at(-1)?.text ?? "", /^sudo npm install/);
    assert.deepEqual(computer.events.slice(-2), [
      "serving ended",
      `deleted ${NPM}`,
    ]);
    assert.deepEqual(
      computer.lines.filter(({ level }) => level !== "info"),
      [],
    );
    assert.equal(
      computer.lines.at(-1)?.line,
      "[test-install] npm: stopped before its end",
    );
  });

  test("while an earlier container is deleted launches no new one", async () => {
    let asked = false;
    const computer = fakeComputer({
      stopAsked: () => asked,
      removing: () => {
        asked = true;
      },
    });
    await testWays(["npm"], {}, subject(), computer.tools);
    assert.equal(asked, true);
    assert.deepEqual(
      computer.events.filter((event) => event.startsWith("launched")),
      [],
    );
  });

  test("while the package is handed to npm begins none of the steps after it", async () => {
    let asked = false;
    const computer = fakeComputer({
      stopAsked: () => asked,
      setUpEnds: (command) => {
        asked ||= command.startsWith("config device add");
        return undefined;
      },
    });
    await testWays(["npm"], {}, subject(), computer.tools);
    assert.deepEqual(
      computer.setUp.filter((command) => command.startsWith("npm config")),
      [],
    );
    assert.deepEqual(computer.events.slice(-2), [
      "serving ended",
      `deleted ${NPM}`,
    ]);
  });

  test("before the first step launches no container at all", async () => {
    const computer = fakeComputer({ stopAsked: () => true });
    assert.equal(await testWays(WAYS, {}, subject(), computer.tools), false);
    assert.deepEqual(computer.events, []);
    assert.deepEqual(computer.lines, []);
  });
});
