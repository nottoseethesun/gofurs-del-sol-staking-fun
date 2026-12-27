/**
 * The app's icon on the new computer: whether it is there, whose it is,
 * and whether opening it shows the app's page. It must do so whether it
 * starts the app or finds it running.
 *
 * A container has no desktop to double-click on. So the icon is opened
 * by `gio`, the tool of GNOME's that reads a desktop entry and starts
 * what it says, as GNOME's own desktop does. The entry asks for a
 * terminal's window. A stand-in for one has the name of the terminal that
 * the system's own desktop comes with. So the test also sees that the
 * system finds that one for an icon. It runs the program in the terminal
 * that the test holds. The page then opens in the default browser. A
 * stand-in for that one keeps the page it was told to open in a file.
 *
 * @module
 */
import { InstallFault } from "./computer.ts";
import { ACCOUNT, type HowRun } from "./person.ts";
import type { LogPlaces } from "./readme.ts";
import { startAgain, tryApp } from "./running-app.ts";
import type { Trial } from "./trial.ts";

/** The folders of the person's home that hold the icon. */
const FOLDERS = ["Desktop", ".local/share/applications"] as const;

/** Whose the icon must be, and what may be done with it. */
const OWN = `${ACCOUNT} 755`;

/** The folder that the stand-in for a terminal's window is put in. */
const WINDOWS_FOLDER = "/usr/local/bin";

/**
 * The stand-in for a terminal's window. `gio` gives it `--`, and then the
 * program that it is to run. As in a real one, the program's keyboard is
 * the terminal, which `gio` gives no program by itself.
 */
const WINDOW = '#!/bin/sh\nshift\nexec "$@" </dev/tty\n';

/** Where the stand-in for a browser keeps the page: at each opening. */
const OPENED = "/tmp/opened-by-the-icon.html";
const OPENED_AGAIN = "/tmp/opened-by-the-icon-again.html";

/**
 * Makes `curl` the default browser.
 *
 * @param file - The file it keeps the page in.
 * @returns How to run a program that has it.
 */
function withBrowser(file: string): HowRun {
  return { settings: [`BROWSER=curl --silent --output ${file}`] };
}

/**
 * Names the icon's file on the desktop, for a shell.
 *
 * @param name - The icon's name.
 * @returns The path, in quotes.
 */
function onDesktop(name: string): string {
  return `"$HOME/${FOLDERS[0]}/${name}.desktop"`;
}

/**
 * Makes the person's desktop folder. A system with a desktop makes one
 * for each account, and the images that LXD starts from do not.
 *
 * @param trial - The test's parts.
 */
export async function makeDesktop({ computer }: Trial): Promise<void> {
  await computer.type(
    "making a desktop folder, as a system with a desktop does",
    `mkdir "$HOME/${FOLDERS[0]}"`,
  );
}

/**
 * Checks that the icon is on the desktop and in the applications menu,
 * and is the person's own, also when root installed the app.
 *
 * @param trial - The test's parts.
 * @param name - The icon's name.
 * @throws {InstallFault} When it is not.
 */
export async function checkIcon(
  { computer, found }: Trial,
  name: string,
): Promise<void> {
  for (const folder of FOLDERS) {
    const { output } = await computer.ask(
      `stat --format='%U %a' "$HOME/${folder}/${name}.desktop"`,
    );
    if (output.trim() !== OWN) {
      throw new InstallFault(
        `the icon "${name}" must be in ~/${folder}, as "${OWN}", and is not`,
        output,
      );
    }
  }
  found(
    `the icon "${name}" is on the desktop and in the applications menu, ` +
      "and is the person's own",
  );
}

/**
 * Checks that there is no icon on the desktop.
 *
 * @param trial - The test's parts.
 * @throws {InstallFault} When there is one.
 */
export async function checkNoIcon({ computer }: Trial): Promise<void> {
  const { output } = await computer.ask(`ls -A "$HOME/${FOLDERS[0]}"`);
  if (output !== "") {
    throw new InstallFault(
      "an install from source must put nothing on the desktop, and did",
      output,
    );
  }
}

/**
 * Deletes the icon, as a person might, so that an update can be seen to
 * put it back.
 *
 * @param trial - The test's parts.
 * @param name - The icon's name.
 */
export async function deleteIcon(
  { computer }: Trial,
  name: string,
): Promise<void> {
  await computer.type(
    "deleting the icon, to see the update put it back",
    FOLDERS.map((folder) => `rm "$HOME/${folder}/${name}.desktop"`).join("\n"),
  );
}

/**
 * Checks that a page was opened in the browser.
 *
 * @param trial - The test's parts.
 * @param file - Where the stand-in for a browser keeps it.
 * @throws {InstallFault} When none was, or another page.
 */
async function checkOpened(
  { computer, expected }: Trial,
  file: string,
): Promise<void> {
  const page = await computer.ask(`cat ${file}`);
  if (!page.stdout.includes(`<title>${expected.name}</title>`)) {
    throw new InstallFault(
      "the icon must open the app's page in the default browser, and did not",
      page.output,
    );
  }
}

/**
 * Opens the icon, looks at the app it started, opens the icon once more
 * while the app runs, and stops the app.
 *
 * @param trial - The test's parts.
 * @param name - The icon's name.
 * @param logs - Where the README says the app's logs are.
 * @throws {InstallFault} For the first thing that is not as it must be.
 */
export async function tryIcon(
  trial: Trial,
  name: string,
  logs: LogPlaces,
): Promise<void> {
  const { computer, system, found } = trial;
  await computer.setUp("placing a stand-in for a terminal's window", [
    "sh",
    "-c",
    'printf \'%s\' "$1" >"$2" && chmod 755 "$2"',
    "sh",
    WINDOW,
    `${WINDOWS_FOLDER}/${system.terminal}`,
  ]);
  await tryApp(trial, {
    what: "opening the icon, as a double-click does",
    text: `gio launch ${onDesktop(name)}\nsleep infinity`,
    how: withBrowser(OPENED),
    logs,
    meanwhile: async () => {
      await checkOpened(trial, OPENED);
      found("the icon opened the page in the default browser");
      /*- What the entry starts, without a window: a start that finds
          the app running, opens its page, and ends. */
      const line = await startAgain(
        trial,
        "opening the icon once more, while the app runs",
        `eval "$(sed -n 's/^Exec=//p' ${onDesktop(name)})"`,
        withBrowser(OPENED_AGAIN),
      );
      await checkOpened(trial, OPENED_AGAIN);
      found("it opened the page again, and started no second copy");
      return [line];
    },
  });
}
