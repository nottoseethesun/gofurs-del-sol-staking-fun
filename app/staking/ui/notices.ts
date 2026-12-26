/**
 * The page's notices: what went wrong, what was done, and what the
 * person may want to know, each in a sentence they can dismiss.
 *
 * A notice has a kind, which sets its color and how a screen reader
 * takes it: an error interrupts (`role="alert"`), and every other kind
 * waits its turn (`role="status"`). A notice may have a key. A new
 * notice with the same key takes the place of the one before, so a
 * read that keeps failing shows one notice, not a pile. The oldest
 * notice makes room once more than {@link MOST} are shown.
 *
 * Changes that show elsewhere on the page are said once to a screen
 * reader through the page's one polite announcer.
 *
 * Each notice is also a `verbose` line of the page's log. So the log
 * says what the person was told, beside what led to it.
 *
 * @module
 */
import { byId } from "../../../lib/ui/dom.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";

/** A notice's kind. */
export type NoticeKind = "status" | "warning" | "error" | "good";

/** The most notices shown at once. */
const MOST = 5;

/** How long the announcer is left empty before it speaks, in ms. */
const ANNOUNCE_AFTER_MS = 150;

/** The page's notices. */
export interface Notices {
  /**
   * Shows a notice.
   *
   * @param kind - Its kind.
   * @param message - What it says.
   * @param key - Names it, so that a later one takes its place.
   */
  readonly show: (kind: NoticeKind, message: string, key?: string) => void;
  /** Takes away the notice of a key, if it is shown. */
  readonly clear: (key: string) => void;
  /** Says something once to a screen reader, without showing it. */
  readonly announce: (message: string) => void;
}

/**
 * Makes a note that stays: a notice with no Dismiss button, for a
 * fact that holds for as long as it is shown, such as a switch of the
 * pool's. The caller puts it in its place, and takes it away.
 *
 * @param kind - Its kind.
 * @param message - What it says.
 * @returns The note, not yet in the page.
 */
export function noteOf(kind: NoticeKind, message: string): HTMLDivElement {
  const note = cloneTemplate("gofurs-notice-template", HTMLDivElement);
  note.classList.add(`gofurs-notice-${kind}`);
  part(note, "text", HTMLParagraphElement).textContent = message;
  part(note, "dismiss", HTMLButtonElement).remove();
  return note;
}

/**
 * Builds the page's notices.
 *
 * @returns The notices.
 */
export function createNotices(): Notices {
  const host = byId("gofurs-notices", HTMLDivElement);
  const announcer = byId("gofurs-announcer", HTMLParagraphElement);
  const keyed = new Map<string, HTMLDivElement>();
  let speaking: number | null = null;

  const remove = (notice: HTMLDivElement): void => {
    notice.remove();
    for (const [key, shown] of keyed) {
      if (shown === notice) {
        keyed.delete(key);
      }
    }
  };

  const make = (kind: NoticeKind, message: string): HTMLDivElement => {
    const notice = cloneTemplate("gofurs-notice-template", HTMLDivElement);
    notice.classList.add(`gofurs-notice-${kind}`);
    notice.setAttribute("role", kind === "error" ? "alert" : "status");
    part(notice, "text", HTMLParagraphElement).textContent = message;
    part(notice, "dismiss", HTMLButtonElement).addEventListener("click", () => {
      remove(notice);
    });
    return notice;
  };

  return {
    show: (kind, message, key) => {
      pageLog.verbose(`[page] notice, ${kind}: ${message}`);
      const notice = make(kind, message);
      const before = key === undefined ? undefined : keyed.get(key);
      if (before === undefined) {
        host.append(notice);
      } else {
        before.replaceWith(notice);
      }
      if (key !== undefined) {
        keyed.set(key, notice);
      }
      while (host.childElementCount > MOST) {
        const oldest = host.firstElementChild;
        if (!(oldest instanceof HTMLDivElement)) {
          break;
        }
        remove(oldest);
      }
    },
    clear: (key) => {
      const shown = keyed.get(key);
      if (shown !== undefined) {
        remove(shown);
      }
    },
    announce: (message) => {
      if (speaking !== null) {
        window.clearTimeout(speaking);
      }
      /*- An announcer speaks when its text changes. Emptying it first
          makes the same sentence speak a second time. */
      announcer.textContent = "";
      speaking = window.setTimeout(() => {
        speaking = null;
        announcer.textContent = message;
      }, ANNOUNCE_AFTER_MS);
    },
  };
}
