/**
 * The way back to the start of the app: the color wheel and the app's
 * name, in the header, which are one link to the app's own address.
 *
 * A press of it returns the page to that address, with no place in the
 * page named after it, and scrolls to the top. Nothing is loaded again.
 * So the wallet stays connected, what a person typed stays, and the
 * Disclosure does not open a second time.
 *
 * A press that asks for more than that, as one with Ctrl held down for a
 * new tab, is left to the browser, which follows the link by itself. So
 * is every press before the page's script runs.
 *
 * @module
 */
import { byId } from "../../../lib/ui/dom.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";

/** What a press of a link says of how it was made. */
export type LinkPress = Pick<
  MouseEvent,
  "altKey" | "button" | "ctrlKey" | "metaKey" | "shiftKey"
>;

/** The page, as far as the way back to its start needs it. */
export interface HomePage {
  /** The address the page shows now. */
  readonly address: () => string;
  /** Shows another address, and loads nothing. */
  readonly show: (address: string) => void;
  /** Scrolls to the top. */
  readonly toTop: () => void;
}

/**
 * Tells whether a press only follows a link, in the tab it is in.
 *
 * @param press - The press. One from the keyboard counts as one of the
 *   main button.
 * @returns Whether no key asks for a new tab, a new window or a
 *   download, and no other button was used.
 */
export function isPlainPress(press: LinkPress): boolean {
  return (
    press.button === 0 &&
    !press.altKey &&
    !press.ctrlKey &&
    !press.metaKey &&
    !press.shiftKey
  );
}

/**
 * Returns the page to its start: the app's own address, and the top.
 *
 * @param home - The app's own address.
 * @param page - The page. One that shows that address already gets no
 *   second entry in the browser's history.
 */
export function goHome(home: string, page: HomePage): void {
  if (page.address() !== home) {
    page.show(home);
  }
  page.toTop();
}

/**
 * Makes the header's link return the page to its start.
 */
export function setUpHomeLink(): void {
  const link = byId("gofurs-home", HTMLAnchorElement);
  const page: HomePage = {
    address: () => window.location.href,
    show: (address) => {
      window.history.pushState(null, "", address);
    },
    toTop: () => {
      const isStill = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      window.scrollTo({ top: 0, behavior: isStill ? "instant" : "smooth" });
    },
  };
  link.addEventListener("click", (event) => {
    if (!isPlainPress(event)) {
      return;
    }
    event.preventDefault();
    pageLog.verbose("[page] back to the start, and to the top");
    goHome(link.href, page);
  });
}
