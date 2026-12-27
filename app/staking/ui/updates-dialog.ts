/**
 * Help → Check for Updates: whether a newer version of the app is out,
 * and the steps to install it.
 *
 * The app's server asks, each time the dialog is opened, and never
 * before that (`lib/updates/release-check.ts`): the client reaches its
 * own server alone. The steps fit the way this copy was installed, with
 * npm, from source or from a release's download, and the system it runs
 * on. The app itself installs nothing.
 *
 * A copy that someone hosts for others gets no steps: a visitor can
 * neither stop nor update it. The dialog says so instead.
 *
 * @module
 */
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import type { UpdateView } from "../../../lib/updates/release-check.ts";
import { ApiError, getJson } from "../../../lib/ui/api.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import type { Copier } from "./copy.ts";
import { openDialog } from "./dialogs.ts";

/** What is said when a check failed with no words of its own. */
const NOT_CHECKED = "The check did not work. The app works as before.";

/** The names of the person's own computer in the app's address. */
const OWN_COMPUTER: ReadonlySet<string> = new Set([
  "127.0.0.1",
  "localhost",
  "[::1]",
]);

/**
 * Words what a check found.
 *
 * @param view - What it found.
 * @returns A sentence or two.
 */
export function updateWords(
  view: Pick<UpdateView, "running" | "latest" | "newer">,
): string {
  const { running, latest: release, newer } = view;
  if (release === null) {
    return (
      "Up to date: no version has been released yet. You are running " +
      `${running}.`
    );
  }
  if (newer) {
    return `Update available: ${release}. You are running ${running}.`;
  }
  return release === running
    ? `Up to date: ${running} is the latest version.`
    : `Up to date: you are running ${running}, and the latest release is ` +
        `${release}.`;
}

/**
 * Tells whether this copy of the app runs on the person's own computer.
 * The server answers at that computer's own names alone. So any other
 * name is that of a web server in front of a hosted copy.
 *
 * @param hostname - The host in the app's address, as the browser has it.
 * @returns Whether it does.
 */
export function runsOnOwnComputer(hostname: string): boolean {
  return OWN_COMPUTER.has(hostname);
}

/**
 * Sets up the dialog.
 *
 * @param copy - Copies a text to the clipboard.
 * @returns Opens it, and asks.
 */
export function setUpUpdatesDialog(copy: Copier): () => void {
  const dialog = byId("gofurs-updates", HTMLDialogElement);
  const said = byId("gofurs-updates-said", HTMLSpanElement);
  const spinner = byId("gofurs-updates-spinner", HTMLSpanElement);
  const get = byId("gofurs-updates-get", HTMLDivElement);
  const steps = byId("gofurs-updates-steps", HTMLElement);
  const terminal = byId("gofurs-updates-terminal", HTMLDivElement);
  const commands = byId("gofurs-updates-commands", HTMLElement);
  const start = byId("gofurs-updates-start", HTMLElement);
  const copied = byId("gofurs-updates-copied", HTMLSpanElement);
  const news = byId("gofurs-updates-news", HTMLAnchorElement);
  const onOwn = runsOnOwnComputer(window.location.hostname);
  setVisible(steps, onOwn);
  setVisible(byId("gofurs-updates-hosted", HTMLParagraphElement), !onOwn);
  /*- The commands last drawn, which the button beside them copies. */
  let toRun: ReadonlyArray<string> = [];

  const say = (text: string, checking: boolean): void => {
    setVisible(spinner, checking);
    said.textContent = text;
  };

  const drawSteps = (view: UpdateView): void => {
    news.href = view.page;
    news.textContent = `What Is New in ${view.latest ?? "It"}`;
    toRun = view.commands;
    commands.textContent = toRun.join("\n");
    start.textContent = view.start;
    setVisible(terminal, toRun.length > 0);
    /*- Each part that is about one way to install names that way. */
    for (const part of steps.querySelectorAll<HTMLElement>("[data-way]")) {
      setVisible(part, part.dataset.way === view.way);
    }
  };

  const check = latest<null, UpdateView>({
    tag: "updates",
    what: "the latest version",
    load: (_ask, signal) => getJson<UpdateView>(API_PATHS.updates, signal),
    draw: (view) => {
      pageLog.info(
        `[updates] running= ${view.running}, latest version= ` +
          `${view.latest ?? "none yet"}, newer= ${view.newer}, ` +
          `installed with= ${view.way}`,
      );
      say(updateWords(view), false);
      if (view.newer) {
        drawSteps(view);
      }
      setVisible(get, view.newer);
    },
    fail: (error) => {
      say(error instanceof ApiError ? error.message : NOT_CHECKED, false);
    },
  });

  byId("gofurs-updates-copy", HTMLButtonElement).addEventListener(
    "click",
    () => {
      const what = toRun.length === 1 ? "Command" : "Commands";
      void copy(toRun.join("\n"), what, copied);
    },
  );
  /*- Once the dialog is closed, no one waits for the answer. */
  dialog.addEventListener("close", check.cancel);
  return () => {
    setVisible(get, false);
    openDialog(dialog);
    say("Checking for updates…", true);
    void check.ask(null);
  };
}
