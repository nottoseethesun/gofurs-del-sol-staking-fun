/**
 * Tests of the two things the page asks of its browser that no test for
 * a feature can find (`lib/ui/browser.ts`): whether it is Safari, and how
 * large its screen is.
 *
 * Safari alone deletes what a site has stored once seven days of use
 * have passed without a click, a tap or a key press on the site. So in
 * Safari alone the page shows a notice with a button before it stores
 * anything. The question is asked in the coarsest way that answers it.
 * A browser that gives client hints is built on Chromium, and is not
 * Safari. Among the others, Safari names itself and a version in its
 * user agent. A browser built on Safari's engine under another name
 * adds a mark of its own, and Brave says that it is Brave.
 *
 * Each user agent here is one a browser sends, written out with the
 * browser's name. What a browser says of itself is read through a
 * stand-in for `navigator` (`helpers/ui-navigator.ts`).
 *
 * The screen's size tells a phone from a tablet: a phone lays the app out
 * at the app's least width, and a tablet at its own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, describe, mock, test } from "node:test";
import { browserFacts, isSafari, viewportFor } from "../lib/ui/browser.ts";
import { withNavigator } from "./helpers/ui-navigator.ts";

/** Safari 17 on a Mac. */
const SAFARI_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

/** Safari on an iPhone. */
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

/**
 * Safari on an iPad, where it asks for a site's mobile page. Where it
 * asks for the desktop page, it sends the user agent of Safari on a
 * Mac.
 */
const SAFARI_IPAD =
  "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

/** Chrome on Windows. Brave on a computer sends the same. */
const CHROME_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Chrome on a Mac. */
const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Edge on Windows. */
const EDGE_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0";

/** Opera on Windows. */
const OPERA_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 OPR/110.0.0.0";

/** Firefox on Windows. */
const FIREFOX_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0";

/** Firefox on Linux. */
const FIREFOX_LINUX =
  "Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0";

/** Chrome on an iPhone, which is built on Safari's engine there. */
const CHROME_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.71 Mobile/15E148 Safari/604.1";

/** Firefox on an iPhone. */
const FIREFOX_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/125.0 Mobile/15E148 Safari/605.1.15";

/** Edge on an iPhone. */
const EDGE_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/124.0.2478.50 Mobile/15E148 Safari/605.1.15";

/** Opera on an iPhone. */
const OPERA_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 OPT/4.6.0";

/** Opera Mini on an iPhone. */
const OPERA_MINI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 13_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) OPiOS/16.0.15.124050 Mobile/15E148 Safari/9537.53";

/** DuckDuckGo on an iPhone. */
const DUCKDUCKGO_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 Ddg/17.4";

/** DuckDuckGo on an iPhone, as its earlier versions named themselves. */
const DUCKDUCKGO_IPHONE_EARLIER =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15";

/** DuckDuckGo on a Mac. */
const DUCKDUCKGO_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 Ddg/17.4";

/** Yandex Browser on an iPhone. */
const YANDEX_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 YaBrowser/24.4.2.640.10 Mobile/15E148 Safari/604.1";

/** Chrome on an Android phone. */
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

/**
 * The browser that came with an Android phone of 2012: it names
 * Safari and a version, and gives no client hints.
 */
const ANDROID_BROWSER =
  "Mozilla/5.0 (Linux; U; Android 4.0.4; en-gb; GT-I9300 Build/IMM76D) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30";

/** Firefox on an Android phone. */
const FIREFOX_ANDROID =
  "Mozilla/5.0 (Android 14; Mobile; rv:125.0) Gecko/125.0 Firefox/125.0";

/** GNOME Web, which is built on Safari's engine. */
const GNOME_WEB =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 Epiphany/605.1.15";

/** A page shown inside an iPhone app, which names neither. */
const IPHONE_APP_VIEW =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

/** Every user agent of the tests, by its browser. */
const EVERY_BROWSER: ReadonlyArray<readonly [string, string]> = [
  ["Safari on a Mac", SAFARI_MAC],
  ["Safari on an iPhone", SAFARI_IPHONE],
  ["Safari on an iPad", SAFARI_IPAD],
  ["Chrome on Windows", CHROME_WINDOWS],
  ["Chrome on a Mac", CHROME_MAC],
  ["Edge on Windows", EDGE_WINDOWS],
  ["Opera on Windows", OPERA_WINDOWS],
  ["Firefox on Windows", FIREFOX_WINDOWS],
  ["Firefox on Linux", FIREFOX_LINUX],
  ["Chrome on an iPhone", CHROME_IPHONE],
  ["Firefox on an iPhone", FIREFOX_IPHONE],
  ["Edge on an iPhone", EDGE_IPHONE],
  ["Opera on an iPhone", OPERA_IPHONE],
  ["Opera Mini on an iPhone", OPERA_MINI_IPHONE],
  ["DuckDuckGo on an iPhone", DUCKDUCKGO_IPHONE],
  ["DuckDuckGo on an iPhone, earlier", DUCKDUCKGO_IPHONE_EARLIER],
  ["DuckDuckGo on a Mac", DUCKDUCKGO_MAC],
  ["Yandex Browser on an iPhone", YANDEX_IPHONE],
  ["Chrome on Android", CHROME_ANDROID],
  ["an old Android browser", ANDROID_BROWSER],
  ["Firefox on Android", FIREFOX_ANDROID],
  ["GNOME Web", GNOME_WEB],
  ["a page inside an iPhone app", IPHONE_APP_VIEW],
];

/**
 * Asks whether a browser is Safari, from its user agent alone: it
 * gives no client hints, and does not say it is Brave.
 *
 * @param userAgent - The browser's user agent.
 * @returns Whether the page takes it for Safari.
 */
function safariBy(userAgent: string): boolean {
  return isSafari({ userAgent, hints: false, brave: false });
}

afterEach(() => {
  mock.restoreAll();
});

describe("isSafari", () => {
  test("is true for Safari on a Mac, on an iPhone and on an iPad", () => {
    assert.equal(safariBy(SAFARI_MAC), true);
    assert.equal(safariBy(SAFARI_IPHONE), true);
    assert.equal(safariBy(SAFARI_IPAD), true);
  });

  test("is false for the browsers built on Chromium on a computer, which give client hints", () => {
    for (const userAgent of [
      CHROME_WINDOWS,
      CHROME_MAC,
      EDGE_WINDOWS,
      OPERA_WINDOWS,
    ]) {
      const facts = { userAgent, hints: true, brave: false };
      assert.equal(isSafari(facts), false, userAgent);
    }
  });

  test("is false for Brave on a computer, which sends Chrome's user agent", () => {
    const facts = { userAgent: CHROME_WINDOWS, hints: true, brave: true };
    assert.equal(isSafari(facts), false);
  });

  test("is false for a browser built on Chromium that gives no client hints: it names Chrome", () => {
    for (const userAgent of [
      CHROME_WINDOWS,
      CHROME_MAC,
      EDGE_WINDOWS,
      OPERA_WINDOWS,
      CHROME_ANDROID,
    ]) {
      assert.equal(safariBy(userAgent), false, userAgent);
    }
  });

  test("is false for Firefox, which names neither Safari nor a version", () => {
    for (const userAgent of [FIREFOX_WINDOWS, FIREFOX_LINUX, FIREFOX_ANDROID]) {
      assert.equal(safariBy(userAgent), false, userAgent);
    }
  });

  test("is false for the other browsers on an iPhone, each by its own mark", () => {
    const marked: ReadonlyArray<readonly [string, string]> = [
      ["CriOS/", CHROME_IPHONE],
      ["FxiOS/", FIREFOX_IPHONE],
      ["EdgiOS/", EDGE_IPHONE],
      ["OPT/", OPERA_IPHONE],
      ["OPiOS/", OPERA_MINI_IPHONE],
      ["Ddg/", DUCKDUCKGO_IPHONE],
      ["DuckDuckGo/", DUCKDUCKGO_IPHONE_EARLIER],
      ["YaBrowser/", YANDEX_IPHONE],
    ];
    for (const [mark, userAgent] of marked) {
      assert.ok(userAgent.includes(mark), `${mark} is not in its user agent`);
      assert.equal(safariBy(userAgent), false, mark);
    }
  });

  test("is false for a browser under another name that sends Safari's user agent with a mark after it", () => {
    for (const userAgent of [DUCKDUCKGO_MAC, GNOME_WEB]) {
      assert.ok(userAgent.includes("Version/"), userAgent);
      assert.ok(userAgent.includes("Safari/"), userAgent);
      assert.equal(safariBy(userAgent), false, userAgent);
    }
  });

  test("is false for an Android browser, even one that names Safari and a version and gives no hints", () => {
    assert.ok(ANDROID_BROWSER.includes("Version/"));
    assert.ok(ANDROID_BROWSER.includes("Safari/"));
    assert.equal(safariBy(ANDROID_BROWSER), false);
    const hinted = { userAgent: CHROME_ANDROID, hints: true, brave: false };
    assert.equal(isSafari(hinted), false);
  });

  test("is false for a browser that says it is Brave, even with Safari's own user agent", () => {
    for (const userAgent of [SAFARI_IPHONE, SAFARI_IPAD, SAFARI_MAC]) {
      const facts = { userAgent, hints: false, brave: true };
      assert.equal(isSafari(facts), false, userAgent);
    }
  });

  test("is false whenever the browser gives client hints, whatever its user agent says", () => {
    for (const [browser, userAgent] of EVERY_BROWSER) {
      const facts = { userAgent, hints: true, brave: false };
      assert.equal(isSafari(facts), false, browser);
    }
  });

  test("is false for a user agent that names no Safari and no version", () => {
    for (const userAgent of [IPHONE_APP_VIEW, "Node.js/26", ""]) {
      assert.equal(safariBy(userAgent), false, userAgent);
    }
  });

  test("takes for Safari only Safari itself, among every browser of these tests", () => {
    const taken = EVERY_BROWSER.filter(([, userAgent]) =>
      safariBy(userAgent),
    ).map(([browser]) => browser);
    assert.deepEqual(taken, [
      "Safari on a Mac",
      "Safari on an iPhone",
      "Safari on an iPad",
    ]);
  });
});

describe("browserFacts", () => {
  test("reads the browser's user agent, with no client hints and no Brave where neither is given", () => {
    const facts = withNavigator({ userAgent: SAFARI_MAC }, browserFacts);
    assert.deepEqual(facts, {
      userAgent: SAFARI_MAC,
      hints: false,
      brave: false,
    });
    assert.equal(isSafari(facts), true);
  });

  test("notes the client hints a browser built on Chromium gives", () => {
    const chrome = {
      userAgent: CHROME_WINDOWS,
      userAgentData: { brands: [], mobile: false, platform: "Windows" },
    };
    assert.deepEqual(withNavigator(chrome, browserFacts), {
      userAgent: CHROME_WINDOWS,
      hints: true,
      brave: false,
    });
  });

  test("notes that a browser says it is Brave", () => {
    const brave = {
      userAgent: SAFARI_IPHONE,
      brave: { isBrave: () => Promise.resolve(true) },
    };
    const facts = withNavigator(brave, browserFacts);
    assert.deepEqual(facts, {
      userAgent: SAFARI_IPHONE,
      hints: false,
      brave: true,
    });
    assert.equal(isSafari(facts), false);
  });
});

describe("viewportFor", () => {
  test("has a phone lay the page out at the page's least width, whichever way it is held", () => {
    assert.equal(viewportFor({ width: 375, height: 667 }, 750), "width=750");
    assert.equal(viewportFor({ width: 932, height: 430 }, 750), "width=750");
    assert.equal(viewportFor({ width: 749, height: 1_100 }, 800), "width=800");
  });

  test("lets the page be as wide as a tablet's screen, whichever way it is held", () => {
    for (const screen of [
      { width: 750, height: 1_100 },
      { width: 820, height: 1_180 },
      { width: 1_180, height: 820 },
    ]) {
      assert.equal(viewportFor(screen, 750), "width=device-width");
    }
  });
});
