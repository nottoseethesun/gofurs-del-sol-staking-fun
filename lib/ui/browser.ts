/**
 * Which browser the page is in: asked for one thing only, that no
 * test for a feature can find.
 *
 * Page code finds out what a browser can do by testing for the
 * feature, and never by the browser's name. One thing is no feature.
 * Safari deletes what a site has kept, script-written storage with
 * it, once seven days of use have passed in which the person did not
 * click, tap or type on the site. So in Safari alone the page shows a
 * notice with a button before it keeps anything
 * (`app/staking/ui/storage-notice.ts`), and for that it must know it
 * is in Safari.
 *
 * The question is asked in the coarsest way that answers it. A
 * browser that gives client hints is built on Chromium, and is not
 * Safari. Among the others, Safari names itself and a version in its
 * user agent, and the browsers built on its engine that go by another
 * name add a mark of their own. A browser that is built on Safari's
 * engine and gives no mark is taken for Safari, and sees the notice
 * too.
 *
 * @module
 */

/** What a browser says of itself, as far as the page asks. */
export interface BrowserFacts {
  /** The browser's user agent text. */
  readonly userAgent: string;
  /** Whether the browser gives client hints, as Chromium's do. */
  readonly hints: boolean;
  /** Whether the browser says it is Brave. */
  readonly brave: boolean;
}

/**
 * The marks of the browsers that name Safari in their user agent and
 * are not Safari: those built on Chromium, and those built on Safari's
 * engine under another name.
 */
const OTHER_NAMES: ReadonlyArray<string> = [
  "Chrome/",
  "Chromium/",
  "Android",
  "CriOS/",
  "FxiOS/",
  "EdgiOS/",
  "OPiOS/",
  "OPT/",
  "Ddg/",
  "DuckDuckGo/",
  "YaBrowser/",
  "Epiphany/",
];

/** What Safari says of itself: a version, and its name. */
const SAFARI_NAMES: ReadonlyArray<string> = ["Version/", "Safari/"];

/**
 * Reads what the browser says of itself.
 *
 * @returns The facts.
 */
export function browserFacts(): BrowserFacts {
  return {
    userAgent: navigator.userAgent,
    hints: "userAgentData" in navigator,
    brave: "brave" in navigator,
  };
}

/**
 * Tells whether the browser is Safari.
 *
 * @param facts - What the browser says of itself.
 * @returns Whether it is Safari, on a computer, a phone or a tablet.
 */
export function isSafari(facts: BrowserFacts): boolean {
  return (
    !facts.hints &&
    !facts.brave &&
    SAFARI_NAMES.every((name) => facts.userAgent.includes(name)) &&
    !OTHER_NAMES.some((name) => facts.userAgent.includes(name))
  );
}
