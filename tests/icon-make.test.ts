/**
 * Tests of the making of the app's desktop icon
 * (`lib/desktop-icon/make-icon.ts`) on each system: where the desktop
 * is, what files are made there, and what is said when none can be. A
 * folder that is a link to another counts as the one it leads to.
 *
 * The computer is made up: its folders, its files, and what its tools
 * answer. So each system's icon is tested on any. One test, on Linux,
 * has the real `create-desktop-shortcuts` write into a folder of the
 * test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { join } from "node:path";
import createDesktopShortcut, {
  type ShortcutOptions,
} from "create-desktop-shortcuts";
import {
  IconError,
  dataHomeOf,
  makeIcon,
  type IconHost,
} from "../lib/desktop-icon/make-icon.ts";
import type { DesktopIcon } from "../lib/desktop-icon/shortcut.ts";
import { modeOf, namesIn, putFolder, textAt } from "./helpers/base-disk.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** The icon of these tests. */
const ICON: DesktopIcon = {
  name: "Made Up",
  command: ["/usr/bin/node", "/srv/app/launcher.js", "--open"],
  picture: "/srv/app/desktop.png",
};

/** What a made-up computer is. */
interface MadeUpComputer {
  /** What each tool answers, by its name; one that is not here fails. */
  readonly tools?: Readonly<Record<string, string>>;
  /** Its folders. */
  readonly folders?: ReadonlyArray<string>;
  /** Its links to folders: for each, the folder it leads to. */
  readonly links?: Readonly<Record<string, string>>;
  /** What the package does: make the file (the usual), or not. */
  readonly makes?: boolean;
  /** What the package gives, and what it says. */
  readonly gives?: boolean;
  readonly says?: string;
  /** What of the computer a test sets itself. */
  readonly host?: Partial<IconHost>;
}

/** A made-up computer, and what was done to it. */
interface Bench {
  readonly host: IconHost;
  /** Each thing done, in order. */
  readonly done: ReadonlyArray<string>;
  /** What the package was told, each time. */
  readonly told: ReadonlyArray<ShortcutOptions>;
  /** The text of each program file written, by its path. */
  readonly programs: ReadonlyMap<string, string>;
}

/**
 * Finds the file the package makes.
 *
 * @param options - What the package is told.
 * @returns The file's path.
 */
function fileOf({ linux, windows, osx }: ShortcutOptions): string {
  if (linux !== undefined) {
    return `${linux.outputPath}/${linux.name}.desktop`;
  }
  return windows === undefined
    ? `${osx?.outputPath}/${osx?.name}`
    : `${windows.outputPath}\\${windows.name}.lnk`;
}

/**
 * Makes up a computer.
 *
 * @param system - Its system, as Node names it.
 * @param computer - What it is.
 * @returns The computer, and what was done to it.
 */
function computerOf(
  system: NodeJS.Platform,
  {
    tools = {},
    folders = ["/home/a/Desktop"],
    links = {},
    makes = true,
    gives = true,
    says,
    host = {},
  }: MadeUpComputer = {},
): Bench {
  const done: Array<string> = [];
  const told: Array<ShortcutOptions> = [];
  const files = new Set<string>();
  const programs = new Map<string, string>();
  return {
    host: {
      system,
      home: "/home/a",
      dataHome: "/home/a/.local/share",
      programs: "/home/a/data",
      run: (tool, args) => {
        done.push(`run ${tool} ${args.at(-1)}`);
        return Promise.resolve(tools[tool] ?? null);
      },
      folderAt: (path) =>
        Promise.resolve(links[path] ?? (folders.includes(path) ? path : null)),
      isThere: (path) => Promise.resolve(files.has(path)),
      makeFolder: (path) => {
        done.push(`folder ${path}`);
        return Promise.resolve();
      },
      writeProgram: (path, text) => {
        done.push(`program ${path}`);
        programs.set(path, text);
        return Promise.resolve();
      },
      create: (options) => {
        const file = fileOf(options);
        done.push(`make ${file}`);
        told.push(options);
        if (makes) {
          files.add(file);
        }
        if (says !== undefined) {
          options.customLogger?.(says);
        }
        return gives;
      },
      ...host,
    },
    done,
    told,
    programs,
  };
}

/**
 * Has an icon refused.
 *
 * @param computer - The computer.
 * @returns What the person is told.
 */
async function refusalOf({ host }: Bench): Promise<string> {
  let said = "";
  await assert.rejects(makeIcon(ICON, host), (error) => {
    assert.ok(error instanceof IconError);
    said = error.message;
    return true;
  });
  return said;
}

describe("the icon on Linux", () => {
  const ON_DESKTOP = "/home/a/Desktop/Made Up.desktop";
  const IN_MENU = "/home/a/.local/share/applications/Made Up.desktop";

  test("is on the desktop, marked as trusted, and in the applications menu", async () => {
    const computer = computerOf("linux", {
      tools: { "xdg-user-dir": "/home/a/Desktop", gio: "" },
    });
    assert.deepEqual(await makeIcon(ICON, computer.host), {
      files: [ON_DESKTOP, IN_MENU],
      noMenu: null,
    });
    assert.deepEqual(computer.done, [
      "run xdg-user-dir DESKTOP",
      `make ${ON_DESKTOP}`,
      "run gio true",
      "folder /home/a/.local/share/applications",
      `make ${IN_MENU}`,
    ]);
    for (const { linux } of computer.told) {
      assert.equal(linux?.filePath, "/usr/bin/env");
      assert.equal(linux?.terminal, true);
      assert.equal(linux?.icon, ICON.picture);
    }
  });

  test("goes where the system says the desktop is, in the person's language", async () => {
    const desktop = "/home/a/Schreibtisch";
    const computer = computerOf("linux", {
      tools: { "xdg-user-dir": desktop },
      folders: [desktop],
    });
    assert.equal(
      (await makeIcon(ICON, computer.host)).files[0],
      `${desktop}/Made Up.desktop`,
    );
  });

  test("goes to the folders that links lead to, which the package itself refuses", async () => {
    const computer = computerOf("linux", {
      links: {
        "/home/a/Desktop": "/data/desk",
        "/home/a/.local/share/applications": "/data/menu",
      },
    });
    assert.deepEqual((await makeIcon(ICON, computer.host)).files, [
      "/data/desk/Made Up.desktop",
      "/data/menu/Made Up.desktop",
    ]);
    assert.deepEqual(
      computer.told.map(({ linux }) => linux?.outputPath),
      ["/data/desk", "/data/menu"],
    );
  });

  test("is on the desktop, and trusted, though the menu cannot have it, which is said", async () => {
    const refused = "EACCES: permission denied, mkdir";
    const computer = computerOf("linux", {
      host: { makeFolder: () => Promise.reject(new Error(refused)) },
    });
    assert.deepEqual(await makeIcon(ICON, computer.host), {
      files: [ON_DESKTOP],
      noMenu: refused,
    });
    assert.equal(computer.done.at(-1), "run gio true");
  });

  test("goes to the folder Desktop, when the system has no word of it", async () => {
    const answers: ReadonlyArray<Readonly<Record<string, string>>> = [
      {},
      { "xdg-user-dir": "" },
    ];
    for (const tools of answers) {
      const { host } = computerOf("linux", { tools });
      assert.equal((await makeIcon(ICON, host)).files[0], ON_DESKTOP);
    }
  });

  test("is made though it cannot be marked as trusted: the desktop then asks once", async () => {
    const { host, done } = computerOf("linux");
    assert.equal((await makeIcon(ICON, host)).files.length, 2);
    assert.ok(done.includes("run gio true"));
  });

  test("is not made for an account with no desktop, and nothing is written", async () => {
    for (const computer of [
      computerOf("linux", { folders: [] }),
      computerOf("linux", {
        tools: { "xdg-user-dir": "/home/a" },
        folders: ["/home/a"],
      }),
      computerOf("linux", {
        tools: { "xdg-user-dir": "/home/a/" },
        folders: ["/home/a/"],
      }),
    ]) {
      assert.equal(
        await refusalOf(computer),
        "this account has no desktop folder.",
      );
      assert.deepEqual(computer.done, ["run xdg-user-dir DESKTOP"]);
    }
  });
});

describe("where a Linux account keeps its programs' data", () => {
  test("is what the system's variable names", () => {
    assert.equal(dataHomeOf("/data/share", "/home/a"), "/data/share");
  });

  test("is the usual folder when the variable is not set, is empty, or names no whole path", () => {
    for (const named of [undefined, "", "share", "./share"]) {
      assert.equal(dataHomeOf(named, "/home/a"), "/home/a/.local/share");
    }
  });
});

describe("the icon on macOS", () => {
  const LINK = "/home/a/Desktop/Made Up";
  const PROGRAM = "/home/a/data/Made Up.command";

  test("is a link to a program file, which has the picture first", async () => {
    const computer = computerOf("darwin");
    assert.deepEqual(await makeIcon(ICON, computer.host), {
      files: [LINK, PROGRAM],
      noMenu: null,
    });
    assert.deepEqual(computer.done, [
      `program ${PROGRAM}`,
      `run osascript ${PROGRAM}`,
      `make ${LINK}`,
    ]);
    assert.match(computer.programs.get(PROGRAM) ?? "", /^#!\/bin\/sh\n/);
    assert.deepEqual(computer.told[0]?.osx, {
      filePath: PROGRAM,
      outputPath: "/home/a/Desktop",
      name: "Made Up",
      overwrite: true,
    });
  });

  test("is refused for a path that a shell would act on, and nothing is written", async () => {
    for (const home of ["/home/$a", '/home/"a', "/home/`a`", "/home/a\\b"]) {
      const computer = computerOf("darwin", {
        folders: [`${home}/Desktop`],
        host: { home, programs: `${home}/data` },
      });
      assert.equal(
        await refusalOf(computer),
        `a link cannot be made for the path ${home}/data/Made Up.command.`,
      );
      assert.deepEqual(computer.done, []);
    }
  });
});

describe("the icon on Windows", () => {
  /** What of a made-up computer is Windows'. */
  const host = { home: "C:\\Users\\a" };

  test("is a shortcut on the desktop that Windows names, as in OneDrive", async () => {
    const desktop = "C:\\Users\\a\\OneDrive\\Desktop";
    const computer = computerOf("win32", {
      tools: { "powershell.exe": desktop },
      folders: [desktop],
      host,
    });
    assert.deepEqual(await makeIcon(ICON, computer.host), {
      files: [`${desktop}\\Made Up.lnk`],
      noMenu: null,
    });
    assert.equal(computer.told[0]?.windows?.filePath, "/usr/bin/node");
  });

  test("goes to the folder Desktop, when Windows has no word of it", async () => {
    const { host: windows } = computerOf("win32", {
      folders: ["C:\\Users\\a\\Desktop"],
      host,
    });
    assert.deepEqual((await makeIcon(ICON, windows)).files, [
      "C:\\Users\\a\\Desktop\\Made Up.lnk",
    ]);
  });

  test("is not taken for made on the package's word alone", async () => {
    const computer = computerOf("win32", {
      folders: ["C:\\Users\\a\\Desktop"],
      makes: false,
      host,
    });
    assert.equal(
      await refusalOf(computer),
      "C:\\Users\\a\\Desktop\\Made Up.lnk could not be made.",
    );
  });
});

describe("an icon that cannot be made", () => {
  test("is told with what the package said, on one line", async () => {
    const computer = computerOf("linux", {
      gives: false,
      says: "ERROR: Could not create LINUX shortcut.\nPATH: /home/a  \n",
    });
    assert.equal(
      await refusalOf(computer),
      "/home/a/Desktop/Made Up.desktop could not be made. ERROR: Could " +
        "not create LINUX shortcut. PATH: /home/a",
    );
  });

  test("is told of a system for which no icon is known", async () => {
    const computer = computerOf("freebsd");
    assert.equal(
      await refusalOf(computer),
      "no icon is known for the system freebsd.",
    );
    assert.deepEqual(computer.done, []);
  });
});

describe("the package itself", () => {
  test(
    "writes a desktop entry that anyone may run, over one made before",
    { skip: process.platform !== "linux" },
    async () => {
      await withTempFolder("icon", async (home) => {
        const desktop = join(home, "Desktop");
        const menu = join(home, "menu", "applications");
        await putFolder(desktop);
        await putFolder(join(home, "menu"));
        const onDisk = async (folder: string): Promise<boolean> =>
          namesIn(folder).then(
            () => true,
            () => false,
          );
        const { host } = computerOf("linux", {
          host: {
            home,
            dataHome: join(home, "menu"),
            folderAt: async (path) => ((await onDisk(path)) ? path : null),
            isThere: async (path) =>
              textAt(path).then(
                () => true,
                () => false,
              ),
            makeFolder: async (path) =>
              (await onDisk(path)) ? undefined : putFolder(path),
            create: createDesktopShortcut,
          },
        });
        const picture = join(home, "desktop.png");
        const files = [desktop, menu].map((at) => join(at, "Made Up.desktop"));
        for (const last of ["--first", "--open"]) {
          const command = ["/usr/bin/node", "/srv/a $b/run.js", last] as const;
          assert.deepEqual(
            await makeIcon({ ...ICON, command, picture }, host),
            { files, noMenu: null },
          );
        }
        for (const file of files) {
          const lines = (await textAt(file)).split("\n");
          assert.ok(lines.includes("[Desktop Entry]"));
          assert.ok(lines.includes("Type=Application"));
          assert.ok(lines.includes("Terminal=true"));
          assert.ok(lines.includes("Name=Made Up"));
          assert.ok(
            lines.includes(
              'Exec="/usr/bin/env" "/usr/bin/node" ' +
                String.raw`"/srv/a \\$b/run.js" "--open"`,
            ),
            lines.join("\n"),
          );
          assert.equal(await modeOf(file), 0o755);
        }
      });
    },
  );
});
