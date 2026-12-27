/**
 * Tests of the install test itself (`scripts/test-install/`): that each
 * install of the app gets a new container of its own, which is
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
import type { ProgramEnd } from "crypto-price-fetchers/lib/lxd-system-test";
import {
  containerFor,
  installsOf,
  WAYS,
  type Install,
  type Way,
} from "../scripts/test-install/cli.ts";
import { testInstalls } from "../scripts/test-install/scenario.ts";
import { SYSTEM_NAMES, SYSTEMS } from "../scripts/test-install/systems.ts";
import {
  ended,
  fakeComputer,
  LATEST_RELEASE,
  onUbuntu,
  subject,
  UNPACKED,
} from "./helpers/install-fakes.ts";

/** Every way, on Ubuntu, and the container of each. */
const EACH = installsOf(undefined, { system: "ubuntu" });
const NPM = containerFor(onUbuntu("npm"));
const RELEASE = containerFor(onUbuntu("release"));
const GIT = containerFor(onUbuntu("git"));

/** Where a release's two files are downloaded to. */
const DOWNLOADS = "/home/ubuntu/gofurs-download";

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
  test("gives each install a new container of its own, and deletes them all", async () => {
    const computer = fakeComputer();
    assert.equal(await testInstalls(EACH, {}, subject(), computer.tools), true);
    assert.deepEqual(
      computer.events.filter((event) => !event.startsWith("terminal")),
      [
        `deleted ${NPM}`,
        `launched ${NPM}`,
        "served gofurs-del-sol-staking-fun as http://127.0.0.1:4873",
        "serving ended",
        `deleted ${NPM}`,
        `deleted ${RELEASE}`,
        `launched ${RELEASE}`,
        `release handed to ${RELEASE}:${DOWNLOADS}`,
        `deleted ${RELEASE}`,
        `deleted ${GIT}`,
        `launched ${GIT}`,
        `copied to ${GIT}:${REPOSITORY}`,
        `deleted ${GIT}`,
      ],
    );
    assert.equal(new Set([NPM, RELEASE, GIT]).size, 3);
    assert.deepEqual(
      new Set(computer.typed.map(({ container }) => container)),
      new Set([NPM, RELEASE, GIT]),
    );
    assert.equal(
      computer.lines.at(-1)?.line,
      "[test-install] the app installs and works: npm on Ubuntu 24.04, " +
        "release on Ubuntu 24.04, git on Ubuntu 24.04",
    );
    assert.deepEqual(
      computer.lines.filter(({ level }) => level !== "info"),
      [],
    );
  });

  test("types the README's own commands to install from npm, each whole", async () => {
    const computer = fakeComputer();
    const { commands } = subject();
    assert.equal(
      await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools),
      true,
    );
    const [open, again] = openings("Gofurs del Sol Staking Fun");
    assert.deepEqual(
      computer.typed.map(({ text }) => text),
      [
        commands.prerequisites.debian,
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

  test("types the README's own commands to verify a release's download, to install from it, and in the app's folder from there on", async () => {
    const computer = fakeComputer();
    const { commands } = subject();
    const { verify, install, start, icon } = commands.release;
    assert.equal(
      await testInstalls([onUbuntu("release")], {}, subject(), computer.tools),
      true,
    );
    const [open, again] = openings("Gofurs del Sol Staking Fun (checkout)");
    assert.deepEqual(
      computer.typed.map(({ folder, text }) => [folder, text]),
      [
        ["/home/ubuntu", commands.prerequisites.debian],
        ["/home/ubuntu", commands.check],
        ["/home/ubuntu", `mkdir ${DOWNLOADS}`],
        ["/home/ubuntu", 'mkdir "$HOME/Desktop"'],
        [DOWNLOADS, verify],
        [DOWNLOADS, install],
        [UNPACKED, start],
        [UNPACKED, start],
        [UNPACKED, `${start} -- --port 5050`],
        [UNPACKED, icon],
        ["/home/ubuntu", open],
        ["/home/ubuntu", again],
      ],
    );
  });

  test("types the README's own commands to install from source, and in the app's folder from there on", async () => {
    const computer = fakeComputer();
    const { commands } = subject();
    assert.equal(
      await testInstalls([onUbuntu("git")], {}, subject(), computer.tools),
      true,
    );
    const app = "/home/ubuntu/gofurs-del-sol-staking-fun";
    const [open, again] = openings("Gofurs del Sol Staking Fun (checkout)");
    assert.deepEqual(
      computer.typed.map(({ folder, text }) => [folder, text]),
      [
        ["/home/ubuntu", commands.prerequisites.debian],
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
    await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools);
    assert.deepEqual(computer.setUp.slice(0, 2), [
      `config device add ${NPM} registry proxy ` +
        "listen=tcp:127.0.0.1:4873 connect=tcp:127.0.0.1:50123 bind=instance",
      "npm config set registry http://127.0.0.1:4873/ --location=global",
    ]);
  });

  test("puts nothing in the place of what npm and GitHub hand out with --published, and takes any version of it", async () => {
    const files =
      "https://github.com/someone/app/releases/download/1.2.3/" +
      "gofurs-del-sol-staking-fun-1.2.3.tar.gz";
    const assets = [files, `${files}.sha256`, "https://github.com/a/b.zip"];
    const computer = fakeComputer({
      answer: (text) =>
        text.endsWith(` '${LATEST_RELEASE}'`)
          ? ended(
              JSON.stringify({
                assets: assets.map((one) => ({ browser_download_url: one })),
              }),
            )
          : undefined,
    });
    const { expected, ...rest } = subject();
    assert.equal(
      await testInstalls(
        EACH,
        { published: true },
        { ...rest, expected: { ...expected, version: null, packages: null } },
        computer.tools,
      ),
      true,
    );
    assert.deepEqual(
      computer.events.filter((event) =>
        /^(?:served|copied|release handed)/.test(event),
      ),
      [],
    );
    const [download] = computer.typed.filter(({ text }) =>
      text.includes("--remote-name-all"),
    );
    assert.equal(download?.folder, DOWNLOADS);
    assert.deepEqual(
      [...(download?.text ?? "").matchAll(/'([^']+)'/g)].map(([, one]) => one),
      [files, `${files}.sha256`],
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
    await testInstalls(EACH, { keep: true }, subject(), computer.tools);
    const ends = computer.events.filter((event) =>
      /^(?:deleted|launched) /.test(event),
    );
    assert.deepEqual(ends, [
      `deleted ${NPM}`,
      `launched ${NPM}`,
      `deleted ${RELEASE}`,
      `launched ${RELEASE}`,
      `deleted ${GIT}`,
      `launched ${GIT}`,
    ]);
    for (const container of [NPM, RELEASE, GIT]) {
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
    assert.equal(
      await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools),
      false,
    );
    const errors = computer.lines.filter(({ level }) => level === "error");
    assert.equal(errors.length, 2);
    assert.match(
      errors[0]?.line ?? "",
      /could not be deleted, so delete it by "lxc delete --force gofurs-del-sol-install-test-ubuntu-npm": no such disk$/,
    );
    assert.equal(errors[1]?.line, "[test-install] FAILED: npm on Ubuntu 24.04");
  });

  test("tells of a container that another run left, before it makes its own", async () => {
    const told =
      "[test-install] npm on Ubuntu 24.04:   one of that name was there from another run, and is deleted";
    for (const leftBefore of [true, false]) {
      const computer = fakeComputer({ leftBefore });
      await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools);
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
      const passed = await testInstalls(
        [onUbuntu("npm")],
        {},
        subject(),
        computer.tools,
      );
      assert.equal(passed, false, refused);
      assert.deepEqual(
        computer.events.slice(-2),
        ["serving ended", `deleted ${NPM}`],
        refused,
      );
    }
  });
});

describe("an install on a system of Red Hat's family", () => {
  const { commands } = subject();
  const onAlmaLinux = (way: Way): Install => ({
    system: "almalinux",
    way,
  });

  test("starts from that system's image, and types the README's steps for its family", async () => {
    const computer = fakeComputer();
    const installs = installsOf(undefined, { system: "almalinux" });
    assert.equal(
      await testInstalls(installs, {}, subject(), computer.tools),
      true,
    );
    const { image } = SYSTEMS.almalinux;
    assert.deepEqual(
      computer.images,
      WAYS.map(() => image),
    );
    const typed = computer.typed.map(({ text }) => text);
    assert.equal(
      typed.filter((text) => text === commands.prerequisites.redhat).length,
      WAYS.length,
    );
    assert.deepEqual(
      typed.filter((text) => text.includes("sudo apt ")),
      [],
    );
  });

  test("opens its icon in the terminal that its own desktop comes with, as every system does", async () => {
    for (const system of SYSTEM_NAMES) {
      const computer = fakeComputer();
      await testInstalls(
        [{ system, way: "npm" }],
        {},
        subject(),
        computer.tools,
      );
      const placed = computer.setUp.filter((command) =>
        command.includes('exec "$@" </dev/tty'),
      );
      assert.equal(placed.length, 1, system);
      const file = `/usr/local/bin/${SYSTEMS[system].terminal}`;
      assert.ok(placed[0]?.endsWith(` ${file}`), `${system} has ${file}`);
    }
  });

  test("gets git by the README's command where the system lacks it, before the app is cloned, and only for that", async () => {
    const noGit = (text: string): Partial<ProgramEnd> | undefined =>
      text === "git --version" ? ended("", 127) : undefined;
    for (const way of WAYS) {
      const computer = fakeComputer({ answer: noGit });
      const passed = await testInstalls(
        [onAlmaLinux(way)],
        {},
        subject(),
        computer.tools,
      );
      assert.equal(passed, true, way);
      const typed = computer.typed.map(({ text }) => text);
      const got = typed.indexOf(commands.git.itself.redhat);
      if (way !== "git") {
        assert.equal(got, -1, `an install by way of ${way} needs no git`);
      } else {
        assert.ok(got > typed.indexOf(commands.check));
        assert.ok(got < typed.indexOf(commands.git.install));
      }
    }
  });

  test("is told as one of that system, in every line of the log", async () => {
    const computer = fakeComputer();
    await testInstalls([onAlmaLinux("npm")], {}, subject(), computer.tools);
    const lines = computer.lines.map(({ line }) => line);
    assert.equal(
      lines.pop(),
      "[test-install] the app installs and works: npm on AlmaLinux 9",
    );
    assert.ok(lines.length > 0);
    assert.deepEqual(
      lines.filter(
        (line) => !line.startsWith("[test-install] npm on AlmaLinux 9: "),
      ),
      [],
    );
    assert.deepEqual(
      lines.filter((line) => /ubuntu/i.test(line)),
      [],
    );
  });

  test("fails without keeping one on another system from being tried", async () => {
    const computer = fakeComputer({
      answer: (text) =>
        text === commands.prerequisites.redhat ? ended("", 1) : undefined,
    });
    const installs = [onAlmaLinux("npm"), onUbuntu("npm")];
    assert.equal(
      await testInstalls(installs, {}, subject(), computer.tools),
      false,
    );
    const lines = computer.lines.map(({ line }) => line);
    assert.equal(lines.at(-1), "[test-install] FAILED: npm on AlmaLinux 9");
    assert.ok(
      lines.some((line) =>
        /^\[test-install\] npm on Ubuntu 24\.04: every check held/.test(line),
      ),
    );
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
    assert.equal(
      await testInstalls(EACH, {}, subject(), computer.tools),
      false,
    );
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
      "[test-install] npm on Ubuntu 24.04: stopped before its end",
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
    await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools);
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
    await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools);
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
    assert.equal(
      await testInstalls(EACH, {}, subject(), computer.tools),
      false,
    );
    assert.deepEqual(computer.events, []);
    assert.deepEqual(computer.lines, []);
  });
});
