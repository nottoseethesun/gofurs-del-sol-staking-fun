/**
 * What the Help menu opens besides the User Manual: Check for Updates,
 * and About.
 *
 * - **Check for Updates** asks whether a newer release is out, each
 *   time it is opened, and never before that. The app's server asks
 *   GitHub (`lib/updates/release-check.ts`): the page itself reaches
 *   its own server alone. The dialog says what came of it, and leads to
 *   the update when there is one.
 * - **About** names the app, its version, its copyright and its
 *   license, links to the project, and leads to Check for Updates.
 *
 * @module
 */
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import type { UpdateView } from "../../../lib/updates/release-check.ts";
import { ApiError, getJson } from "../../../lib/ui/api.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import type { ClientInfo } from "./client-info.ts";
import { openDialog } from "./dialogs.ts";

/** What is said when a check failed with no words of its own. */
const NOT_CHECKED = "The check did not work. The app works as before.";

/**
 * Words what a check found.
 *
 * @param view - What it found.
 * @returns A sentence or two.
 */
export function updateWords(view: UpdateView): string {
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
 * Sets up the two dialogs, and makes the Help menu's items open them.
 *
 * @param info - What the server told the page when it opened.
 */
export function setUpHelpDialogs(
  info: Pick<ClientInfo, "version" | "network">,
): void {
  const updates = byId("gofurs-updates", HTMLDialogElement);
  const said = byId("gofurs-updates-said", HTMLSpanElement);
  const spinner = byId("gofurs-updates-spinner", HTMLSpanElement);
  const get = byId("gofurs-updates-get", HTMLDivElement);
  const news = byId("gofurs-updates-news", HTMLAnchorElement);
  const about = byId("gofurs-about", HTMLDialogElement);

  const say = (text: string, checking: boolean): void => {
    setVisible(spinner, checking);
    said.textContent = text;
  };

  const check = latest<null, UpdateView>({
    tag: "updates",
    what: "the latest release",
    load: (_ask, signal) => getJson<UpdateView>(API_PATHS.updates, signal),
    draw: (view) => {
      pageLog.info(
        `[updates] running= ${view.running}, latest release= ` +
          `${view.latest ?? "none yet"}, newer= ${view.newer}`,
      );
      say(updateWords(view), false);
      if (view.newer) {
        news.href = view.page;
        news.textContent = `What is new in ${view.latest ?? "it"}`;
      }
      setVisible(get, view.newer);
    },
    fail: (error) => {
      say(error instanceof ApiError ? error.message : NOT_CHECKED, false);
    },
  });

  const openUpdates = (): void => {
    setVisible(get, false);
    openDialog(updates);
    say("Checking for updates…", true);
    void check.ask(null);
  };

  /*- Once the dialog is closed, no one waits for the answer. */
  updates.addEventListener("close", check.cancel);
  byId("gofurs-open-updates", HTMLButtonElement).addEventListener(
    "click",
    openUpdates,
  );
  /*- About closes first, so that one dialog is open at a time. The
      focus then goes back to where it was before About. */
  byId("gofurs-about-updates", HTMLButtonElement).addEventListener(
    "click",
    () => {
      about.close();
      openUpdates();
    },
  );
  byId("gofurs-open-about", HTMLButtonElement).addEventListener("click", () => {
    openDialog(about);
  });
  byId("gofurs-about-version", HTMLParagraphElement).textContent =
    `Version ${info.version}, on ${info.network}.`;
}
