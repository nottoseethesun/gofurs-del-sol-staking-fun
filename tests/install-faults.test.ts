/**
 * Tests that the install test (`scripts/test-install/`) can fail. One
 * thing at a time is not as the README promises on the new computer. The
 * test must then fail, say what it was in one line, show what the
 * program wrote below it, delete the container, and still try the next
 * install.
 *
 * The computer is a stand-in (`helpers/install-fakes.ts`). So no test
 * needs LXD or the internet.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  containerFor,
  installsOf,
  titleOf,
  type Way,
} from "../scripts/test-install/cli.ts";
import { testInstalls } from "../scripts/test-install/scenario.ts";
import type { KeptLine } from "./helpers/base-log.ts";
import {
  curled,
  ended,
  fakeComputer,
  LATEST_RELEASE,
  LISTED,
  LOG_OF_A_RUN,
  onUbuntu,
  SAYS,
  subject,
  type Broken,
} from "./helpers/install-fakes.ts";

/** What is broken, the way it is tried in, and what the test must tell. */
interface Fault {
  readonly name: string;
  readonly way: Way;
  readonly broken: Broken;
  /** The one line. */
  readonly says: RegExp;
  /** What the program wrote, shown below it. */
  readonly shows: ReadonlyArray<string>;
}

/** Every way, on one system. */
const EACH = installsOf(undefined, { system: "ubuntu" });

/** The last line the app writes in a terminal, on the stand-in computer. */
const SCREEN = "the app's last line";

/**
 * Answers the texts that match a pattern, and leaves the others.
 *
 * @param pattern - Which texts.
 * @param stdout - What comes of them.
 * @param status - Their exit code.
 * @returns What is broken.
 */
function answering(pattern: RegExp, stdout: string, status = 0): Broken {
  return {
    answer: (text) => (pattern.test(text) ? ended(stdout, status) : undefined),
  };
}

const FAULTS: ReadonlyArray<Fault> = [
  {
    name: "a computer that has Node.js already",
    way: "npm",
    broken: answering(/^command -v node npm$/, "/usr/bin/node\n"),
    says: /the new computer must have no Node\.js yet, and has one$/,
    shows: ["/usr/bin/node"],
  },
  {
    name: "README steps that bring too old a Node.js",
    way: "git",
    broken: answering(/^node --version/, "v18.19.1\n9.2.0\n"),
    says: /runs on Node\.js >=26, and the computer has Node\.js "v18\.19\.1" and npm "9\.2\.0"$/,
    shows: [],
  },
  {
    name: "README steps that bring no npm",
    way: "npm",
    broken: answering(/^node --version/, "v26.15.1\n"),
    says: /has Node\.js "v26\.15\.1" and npm ""$/,
    shows: [],
  },
  {
    name: "an install that fails",
    way: "npm",
    broken: answering(
      /^sudo npm install/,
      "npm error code E404\r\nnpm error 404 Not Found\r\n",
      1,
    ),
    says: /typing the README's install from npm failed with exit code 1$/,
    shows: ["npm error code E404", "npm error 404 Not Found"],
  },
  {
    name: "a package that npm took in another version than the tested one",
    way: "npm",
    broken: answering(/^npm ls /, LISTED.replace("ajv@8.20.0", "ajv@8.21.0")),
    says: /npm must take the versions that package-lock\.json has, and took others$/,
    shows: ["ajv@8.21.0"],
  },
  {
    name: "an npm that names no package of the app's",
    way: "npm",
    broken: answering(/^npm ls /, "/usr/lib:lib@\n"),
    says: /npm must name the app's packages$/,
    shows: ["/usr/lib:lib@"],
  },
  {
    name: "a download that is not as its hash says",
    way: "release",
    broken: answering(
      /^sha256sum /,
      "gofurs-del-sol-staking-fun-1.2.3.tar.gz: FAILED\n",
      1,
    ),
    says: /typing the README's check of the download failed with exit code 1$/,
    shows: ["gofurs-del-sol-staking-fun-1.2.3.tar.gz: FAILED"],
  },
  {
    name: "a check of the download that says something else than OK",
    way: "release",
    broken: answering(/^sha256sum /, "nothing to check\n"),
    says: /the check of the download must say OK$/,
    shows: ["nothing to check"],
  },
  {
    name: "a step that takes too long",
    way: "git",
    broken: {
      answer: (text) =>
        text.startsWith("git clone")
          ? { status: null, stdout: "", output: "still cloning\n" }
          : undefined,
    },
    says: /typing the README's install from source took too long, or could not be started$/,
    shows: ["still cloning"],
  },
  {
    name: "an install from npm that makes no icon",
    way: "npm",
    broken: answering(/^stat /, "stat: cannot statx: No such file\n", 1),
    says: /the icon "Gofurs del Sol Staking Fun" must be in ~\/Desktop, as "ubuntu 755", and is not$/,
    shows: ["stat: cannot statx: No such file"],
  },
  {
    name: "an icon that belongs to root",
    way: "npm",
    broken: answering(/^stat .*applications/, "root 755\n"),
    says: /must be in ~\/\.local\/share\/applications, as "ubuntu 755", and is not$/,
    shows: ["root 755"],
  },
  {
    name: "an install from source that puts something on the desktop",
    way: "git",
    broken: answering(/^ls -A /, "An icon.desktop\n"),
    says: /must put nothing on the desktop, and did$/,
    shows: ["An icon.desktop"],
  },
  {
    name: "an app that ends by itself",
    way: "npm",
    broken: { endsWith: 1 },
    says: /the app ended by itself with exit code 1$/,
    shows: [SCREEN],
  },
  {
    name: "an app that never gets ready",
    way: "npm",
    broken: answering(/\/api\/app'$/, curled("starting", 503)),
    says: /the app was not ready within 180 seconds$/,
    shows: [SCREEN],
  },
  {
    name: "another app at the address",
    way: "npm",
    broken: answering(
      /\/api\/app'$/,
      curled(JSON.stringify({ ...SAYS, name: "Another app" })),
    ),
    says: /the app must be Gofurs del Sol Staking Fun 1\.2\.3 and says: .*Another app/,
    shows: [],
  },
  {
    name: "another version of the app",
    way: "npm",
    broken: answering(
      /\/api\/app'$/,
      curled(JSON.stringify({ ...SAYS, version: "1.2.2" })),
    ),
    says: /the app must be Gofurs del Sol Staking Fun 1\.2\.3 and says: .*1\.2\.2/,
    shows: [],
  },
  {
    name: "a page of another title",
    way: "npm",
    broken: answering(/4747\/'$/, curled("<title>Welcome</title>")),
    says: /the page's title is not "Gofurs del Sol Staking Fun"$/,
    shows: [],
  },
  {
    name: "a file of the page that is missing",
    way: "npm",
    broken: answering(/\/styles\.css'$/, curled("no such file", 404)),
    says: /\/styles\.css must answer 200, and answered 404, with 12 bytes$/,
    shows: ["no such file"],
  },
  {
    name: "a file of the page that is empty",
    way: "npm",
    broken: answering(/\/user-manual\.html'$/, curled("")),
    says: /\/user-manual\.html must answer 200, and answered 200, with 0 bytes$/,
    shows: [],
  },
  {
    name: "pool figures that do not come",
    way: "git",
    broken: answering(/\/api\/overview'$/, "", 28),
    says: /\/api\/overview must answer 200, and answered nothing$/,
    shows: [],
  },
  {
    name: "an app that Ctrl+C does not stop",
    way: "npm",
    broken: { exit: () => undefined },
    says: /Ctrl\+C did not stop the app within 30 seconds$/,
    shows: [SCREEN],
  },
  {
    name: "an app that ends in disorder",
    way: "npm",
    broken: { exit: () => 1 },
    says: /after Ctrl\+C the exit code must be 130, and is 1$/,
    shows: [SCREEN],
  },
  {
    name: "a log that is not where the README says",
    way: "npm",
    broken: answering(/^cat ~/, "cat: No such file or directory\n", 1),
    says: /~\/\.local\/state\/gofurs-del-sol-staking-fun\/gofurs-del-sol-staking-fun\.log must hold the run, down to its orderly end, and does not$/,
    shows: ["cat: No such file or directory"],
  },
  {
    name: "a log that breaks off",
    way: "git",
    broken: answering(
      /^cat \/home\//,
      LOG_OF_A_RUN.split("\n").slice(0, 1).join("\n"),
    ),
    says: /\/home\/ubuntu\/gofurs-del-sol-staking-fun\/logs\/gofurs-del-sol-staking-fun\.log must hold the run, down to its orderly end, and does not$/,
    shows: LOG_OF_A_RUN.split("\n").slice(0, 1),
  },
  {
    name: "an error log that holds something",
    way: "npm",
    broken: answering(/^if \[ -e /, "[http] ERROR something\n"),
    says: /~\/\.local\/state\/gofurs-del-sol-staking-fun\/error\.log must not be there, since nothing may go wrong, and is$/,
    shows: ["[http] ERROR something"],
  },
  {
    name: "an icon that opens no page",
    way: "npm",
    broken: answering(/^cat \/tmp\/opened-by-the-icon\.html$/, "", 1),
    says: /the icon must open the app's page in the default browser, and did not$/,
    shows: [],
  },
  {
    name: "an icon that opens nothing when the app runs already",
    way: "git",
    broken: answering(/^cat \/tmp\/opened-by-the-icon-again\.html$/, "", 1),
    says: /the icon must open the app's page in the default browser, and did not$/,
    shows: [],
  },
  {
    name: "an icon that fails when the app runs already",
    way: "npm",
    broken: answering(/^eval /, "Cannot listen on 4747\n", 1),
    says: /opening the icon once more, while the app runs failed with exit code 1$/,
    shows: ["Cannot listen on 4747"],
  },
  {
    name: "a second start by the command that fails",
    way: "git",
    broken: answering(/^npm start$/, "Cannot listen on 4747\n", 1),
    says: /typing the same command once more, while the app runs failed with exit code 1$/,
    shows: ["Cannot listen on 4747"],
  },
  {
    name: "a second start that ends without a word",
    way: "npm",
    broken: answering(/^gofurs-del-sol-staking-fun$/, "[staking] starts\n"),
    says: /a start while the app runs must say that it runs at http:\/\/127\.0\.0\.1:4747, and did not$/,
    shows: ["[staking] starts"],
  },
  {
    name: "a start on another port that runs beside the app",
    way: "npm",
    broken: {
      answer: (text) =>
        text.endsWith("--port 5050")
          ? { status: null, stdout: "", output: "open http://127.0.0.1:5050\n" }
          : undefined,
    },
    says: /typing it with another port took too long, or could not be started$/,
    shows: ["open http://127.0.0.1:5050"],
  },
  {
    name: "a log that does not tell of a second start",
    way: "npm",
    broken: answering(/^cat ~/, LOG_OF_A_RUN),
    says: /gofurs-del-sol-staking-fun\.log must tell of each start that was made while the app ran, and lacks one$/,
    shows: [
      "[staking] Gofurs del Sol Staking Fun runs already, at " +
        "http://127.0.0.1:4747, as process 7 since " +
        "2026-10-07T12:00:01.000Z. One copy runs at a time, so this start, " +
        "process 100, ends here.",
    ],
  },
  {
    name: "an uninstall that leaves the command",
    way: "npm",
    broken: answering(
      /^command -v gofurs-del-sol-staking-fun$/,
      "/usr/bin/gofurs-del-sol-staking-fun\n",
    ),
    says: /the command must be gone, and is still at \/usr\/bin\/gofurs-del-sol-staking-fun$/,
    shows: [],
  },
];

/**
 * Reads what the log shows of a program below a fault.
 *
 * @param lines - The log's lines.
 * @param way - The way that failed.
 * @returns Each line the program wrote.
 */
function shownBelow(
  lines: ReadonlyArray<KeptLine>,
  way: Way,
): ReadonlyArray<string> {
  const before = `[test-install] ${titleOf(onUbuntu(way))}:   | `;
  return lines
    .filter(({ line }) => line.startsWith(before))
    .map(({ line }) => line.slice(before.length));
}

describe("the install test fails for", () => {
  for (const { name, way, broken, says, shows } of FAULTS) {
    test(name, async () => {
      const computer = fakeComputer(broken);
      assert.equal(
        await testInstalls([onUbuntu(way)], {}, subject(), computer.tools),
        false,
      );
      const errors = computer.lines.filter(({ level }) => level === "error");
      assert.equal(errors.length, 2);
      const [fault, end] = errors;
      assert.ok(fault !== undefined);
      assert.match(fault.line, says);
      assert.ok(
        fault.line.startsWith(`[test-install] ${titleOf(onUbuntu(way))}: `),
      );
      assert.doesNotMatch(fault.line, /[\r\n]/, "it is one line");
      assert.equal(fault.thrown, undefined, "a fault needs no stack");
      assert.deepEqual(shownBelow(computer.lines, way), shows);
      assert.equal(
        end?.line,
        `[test-install] FAILED: ${titleOf(onUbuntu(way))}`,
      );
      assert.equal(
        computer.events.at(-1),
        `deleted ${containerFor(onUbuntu(way))}`,
      );
    });
  }
});

describe("a way that fails", () => {
  test("keeps the others from nothing", async () => {
    const computer = fakeComputer({
      answer: (text) =>
        text.startsWith("sudo npm install") ? ended("", 1) : undefined,
    });
    assert.equal(
      await testInstalls(EACH, {}, subject(), computer.tools),
      false,
    );
    for (const way of ["release", "git"] as const) {
      const held = `[test-install] ${titleOf(onUbuntu(way))}: every check held`;
      assert.ok(
        computer.lines.some(({ line }) => line.startsWith(held)),
        way,
      );
    }
    assert.equal(
      computer.lines.at(-1)?.line,
      "[test-install] FAILED: npm on Ubuntu 24.04",
    );
  });

  test("for want of a release's two files says how many there are", async () => {
    const file = "https://github.com/a/b/gofurs-del-sol-staking-fun-1.tar.gz";
    for (const [assets, count] of [
      [[], 0],
      [[{ browser_download_url: file }, { name: "no address" }], 1],
      [[{ browser_download_url: `${file}'; rm -rf ~'` }], 0],
    ] as const) {
      const computer = fakeComputer({
        answer: (text) =>
          text.endsWith(` '${LATEST_RELEASE}'`)
            ? ended(JSON.stringify({ assets }))
            : undefined,
      });
      assert.equal(
        await testInstalls(
          [onUbuntu("release")],
          { published: true },
          subject(),
          computer.tools,
        ),
        false,
      );
      assert.equal(
        computer.lines.find(({ level }) => level === "error")?.line,
        "[test-install] release on Ubuntu 24.04: the latest release must " +
          "have a tarball and the file with its hash, and has " +
          `${count} such files`,
      );
    }
  });

  test("ends the serving of the package, and takes the app's terminal away", async () => {
    const computer = fakeComputer({ exit: () => undefined });
    await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools);
    assert.deepEqual(computer.events.slice(-3), [
      "terminal closed",
      "serving ended",
      `deleted ${containerFor(onUbuntu("npm"))}`,
    ]);
  });

  test("for want of a container says why, in the words LXD gave", async () => {
    const computer = fakeComputer({
      launching: () => {
        throw new Error(
          "Launching the container failed with exit code 1:\n" +
            "Creating the instance\nError: no space left on device",
        );
      },
    });
    assert.equal(
      await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools),
      false,
    );
    assert.equal(
      computer.lines.find(({ level }) => level === "error")?.line,
      "[test-install] npm on Ubuntu 24.04: creating it failed: Launching the container " +
        "failed with exit code 1",
    );
    assert.deepEqual(shownBelow(computer.lines, "npm"), [
      "Creating the instance",
      "Error: no space left on device",
    ]);
  });

  test("for want of a container calls none kept, and none left to delete by hand", async () => {
    const npm = onUbuntu("npm");
    for (const keep of [false, true]) {
      const computer = fakeComputer({
        launching: () => {
          throw new Error("Launching the container failed with exit code 1");
        },
      });
      await testInstalls([npm], { keep }, subject(), computer.tools);
      assert.deepEqual(
        computer.lines
          .map(({ line }) => line)
          .filter((line) => /is kept|by hand|lxc delete/.test(line)),
        [],
        String(keep),
      );
      /*- LXD may have made a part of one before it failed. */
      assert.equal(computer.events.at(-1), `deleted ${containerFor(npm)}`);
    }
  });

  test("for a mistake in the test itself keeps the stack of it", async () => {
    const mistake = new TypeError("a mistake");
    const computer = fakeComputer({
      answer: () => {
        throw mistake;
      },
    });
    await testInstalls([onUbuntu("npm")], {}, subject(), computer.tools);
    const error = computer.lines.find(({ level }) => level === "error");
    assert.equal(error?.line, "[test-install] npm on Ubuntu 24.04: a mistake");
    assert.equal(error?.thrown, mistake);
  });
});
