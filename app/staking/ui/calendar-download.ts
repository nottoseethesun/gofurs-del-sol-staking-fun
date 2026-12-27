/**
 * The calendar files of the wallet's unlock dates, below its stakes.
 *
 * Three buttons offer the same dates in three formats: iCalendar,
 * which most calendars import, and the tables Google Calendar and
 * Outlook import. The server writes the file
 * (`lib/staking/calendar.ts`), with one entry for each open stake and a
 * reminder a day before it unlocks. The page hands it to the browser to
 * save. The times in the two tables are written in the browser's time
 * zone, which the page names in its request.
 *
 * An entry names the transaction that made its stake, which only the
 * wallet's past tells. So a file asked for while that past is read for
 * the first time waits for it, and the status says so. When the wallet
 * changes meanwhile, the file is let go: it would be of the wallet
 * before.
 *
 * @module
 */
import {
  API_PATHS,
  CALENDAR_FORMATS,
  type CalendarBody,
  type CalendarFormat,
} from "../../../lib/staking/api-paths.ts";
import type { CalendarFileView } from "../../../lib/staking/view-types.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import {
  byId,
  onPress,
  within,
  type PressButton,
} from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import type { PastKeeper } from "./kept-past.ts";
import type { LocalSettings } from "./local-settings.ts";

/** How long the browser is given to start saving, in milliseconds. */
const SAVE_MS = 60_000;

/** What the status says while the file is made. */
const MAKING =
  "Making the calendar file. It names the transaction that made each " +
  "stake, so it waits while this wallet's past is still being read.";

/** What the status says when the file could not be made. */
const FAILED =
  "The calendar file could not be made just now. Nothing else is " +
  "affected; try again in a moment.";

/** One request for a file. */
export interface CalendarAsk {
  /** The wallet whose stakes the file is of. */
  readonly wallet: string;
  /** The file's format. */
  readonly format: CalendarFormat;
}

/**
 * Writes what was saved, in a sentence.
 *
 * @param file - The file.
 * @returns The sentence, with a warning when a stake's entry lacks the
 *   transaction that made it.
 */
export function savedText(file: CalendarFileView): string {
  const stakes = file.stakes === 1 ? "1 stake" : `${file.stakes} stakes`;
  const said = `Saved ${file.filename}, with ${stakes}. Import it in your calendar.`;
  if (file.withoutTransaction === 0) {
    return said;
  }
  const lacking =
    file.withoutTransaction === 1
      ? "One entry lacks"
      : `${file.withoutTransaction} entries lack`;
  return (
    `${said} ${lacking} the transaction that made the stake, which the ` +
    "network's past did not give up just now."
  );
}

/**
 * Asks the app for a calendar file.
 *
 * What this browser kept of the past is handed over first, as before
 * each read of the past. So an app that was started again meanwhile
 * reads only what is newer.
 *
 * @param keeper - The keeping of the chain's past in this browser.
 * @param settings - What the person set in this browser.
 * @param ask - The wallet, and the file's format.
 * @param signal - Ends the call early.
 * @returns The file.
 */
export async function askForFile(
  keeper: Pick<PastKeeper, "hand">,
  settings: Pick<LocalSettings, "along">,
  ask: CalendarAsk,
  signal: AbortSignal,
): Promise<CalendarFileView> {
  await keeper.hand(ask.wallet, signal);
  const body: CalendarBody = {
    ...ask,
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...settings.along(),
  };
  return postJson<CalendarFileView>(API_PATHS.calendar, body, signal);
}

/** The calendar buttons, as the page's entry uses them. */
export interface CalendarButtons {
  /** The connected wallet changed: a file on its way is of another one. */
  readonly walletChanged: () => void;
}

/**
 * Makes the three calendar buttons work.
 *
 * @param wallet - The connected wallet's address; `null` when none is.
 * @param keeper - The keeping of the chain's past in this browser.
 * @param settings - What the person set in this browser.
 * @returns The buttons.
 */
export function setUpCalendar(
  wallet: () => string | null,
  keeper: Pick<PastKeeper, "hand">,
  settings: Pick<LocalSettings, "along">,
): CalendarButtons {
  const group = byId("gofurs-calendar", HTMLDivElement);
  const status = byId("gofurs-calendar-status", HTMLParagraphElement);
  const link = byId("gofurs-calendar-link", HTMLAnchorElement);
  const buttons: Array<PressButton> = [];

  const setBusy = (busy: boolean): void => {
    for (const button of buttons) {
      button.setOff(busy);
    }
  };

  /*- Hands the file to the browser, through a link that names it. */
  const save = (file: CalendarFileView): void => {
    const address = URL.createObjectURL(
      new Blob([file.content], { type: file.type }),
    );
    link.href = address;
    link.download = file.filename;
    link.click();
    window.setTimeout(() => {
      URL.revokeObjectURL(address);
    }, SAVE_MS);
  };

  const reader = latest<CalendarAsk, CalendarFileView>({
    tag: "calendar",
    what: "a calendar file",
    load: (ask, signal) => askForFile(keeper, settings, ask, signal),
    draw: (file) => {
      pageLog.info(
        `[calendar] made ${file.filename}: stakes= ${file.stakes}, ` +
          `without their transaction= ${file.withoutTransaction}`,
      );
      setBusy(false);
      save(file);
      status.textContent = savedText(file);
    },
    fail: (error) => {
      setBusy(false);
      status.textContent =
        error instanceof ApiError && error.status !== 0
          ? error.message
          : FAILED;
    },
  });

  for (const format of CALENDAR_FORMATS) {
    const button = within(
      group,
      `button[data-calendar="${format}"]`,
      HTMLButtonElement,
    );
    buttons.push(
      onPress(button, () => {
        const address = wallet();
        if (address === null) {
          return;
        }
        setBusy(true);
        status.textContent = MAKING;
        void reader.ask({ wallet: address, format });
      }),
    );
  }
  return {
    walletChanged: () => {
      reader.cancel();
      setBusy(false);
      status.textContent = "";
    },
  };
}
