/**
 * The calendar files of the wallet's unlock dates, below its stakes.
 *
 * Three buttons offer the same dates in three formats: iCalendar,
 * which most calendars import, and the tables Google Calendar and
 * Outlook import. The server writes the file
 * (`lib/staking/calendar.ts`), with
 * one entry for each open stake and a reminder a day before it
 * unlocks. The page hands it to the browser to save. The times in the
 * two tables are written in the browser's time zone, which the page
 * names in its request.
 *
 * @module
 */
import {
  API_PATHS,
  CALENDAR_FORMATS,
  type CalendarFormat,
} from "../../../lib/staking/api-paths.ts";
import type { CalendarFileView } from "../../../lib/staking/view-types.ts";
import { ApiError, getJson } from "../../../lib/ui/api.ts";
import { byId } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";

/** How long the browser is given to start saving, in milliseconds. */
const SAVE_MS = 60_000;

/** What the status says when the file could not be made. */
const FAILED =
  "The calendar file could not be made just now. Nothing else is " +
  "affected; try again in a moment.";

/** One request for a file. */
interface Ask {
  readonly wallet: string;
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
 * Makes the three calendar buttons work.
 *
 * @param wallet - The connected wallet's address; `null` when none is.
 */
export function setUpCalendar(wallet: () => string | null): void {
  const group = byId("gofurs-calendar", HTMLDivElement);
  const status = byId("gofurs-calendar-status", HTMLParagraphElement);
  const link = byId("gofurs-calendar-link", HTMLAnchorElement);
  const buttons = [...group.querySelectorAll("button[data-calendar]")].filter(
    (button): button is HTMLButtonElement =>
      button instanceof HTMLButtonElement,
  );

  const setBusy = (busy: boolean): void => {
    for (const button of buttons) {
      button.disabled = busy;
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

  const reader = latest<Ask, CalendarFileView>({
    load: (ask, signal) => {
      const query = new URLSearchParams({
        wallet: ask.wallet,
        format: ask.format,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      return getJson<CalendarFileView>(
        `${API_PATHS.calendar}?${query.toString()}`,
        signal,
      );
    },
    draw: (file) => {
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

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const address = wallet();
      const format = CALENDAR_FORMATS.find(
        (item) => item === button.getAttribute("data-calendar"),
      );
      if (address === null || format === undefined) {
        return;
      }
      setBusy(true);
      status.textContent = "Making the calendar file…";
      void reader.ask({ wallet: address, format });
    });
  }
}
