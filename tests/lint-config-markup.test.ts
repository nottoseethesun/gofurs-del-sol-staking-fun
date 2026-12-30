/**
 * Tests of what the CSS lint and the HTML lint refuse, through their
 * own configurations (`.stylelintrc.json`, `npm run lint:css`, and
 * `.htmlvalidate.json`, `npm run lint:html`). Every class starts with
 * `gofurs-`. No name starts with a digit, in a stylesheet or a page,
 * and no stylesheet escapes one. No declaration is `!important`, and no
 * element carries a style of its own. Every button has words, unless a
 * comment exempts the template it stands in. No heading skips a level,
 * and no accessibility check is switched off. Each test lints a few
 * lines of CSS or of HTML. No file is read as a stylesheet or a page.
 *
 * ESLint's two passes are tested in `lint-config.test.ts`,
 * `lint-config-bans.test.ts` and `lint-config-security.test.ts`.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  accessibilityChecksOff,
  cssLeftOut,
  cssReportsOf,
  cssRule,
  cssRulesBroken,
  htmlRulesBroken,
} from "./helpers/scripts-lint.ts";
import { repositoryList } from "./helpers/scripts-repository.ts";

/** A keyframes rule's two frames, laid out. */
const FRAMES = [
  "from {",
  "  opacity: 0;",
  "}",
  "",
  "to {",
  "  opacity: 1;",
  "}",
];

/** A rule nested in an at-rule, laid out. */
const NESTED = [".gofurs-a {", "  color: red;", "}"];

describe("the CSS lint (.stylelintrc.json)", () => {
  test("reads every stylesheet of the repository, and none that a build or a tool writes", async () => {
    const files = repositoryList().filter((file) => file.endsWith(".css"));
    assert.ok(files.includes("app/staking/ui/styles.css"));
    for (const file of files) {
      assert.equal(await cssLeftOut(file), false, file);
    }
    for (const path of [
      "app/staking/dist/styles-0123456789abcdef.css",
      "_site/styles.css",
      "tmp/notes.css",
    ]) {
      assert.equal(await cssLeftOut(path), true, path);
    }
  });

  test("refuses a class that does not start with gofurs-", async () => {
    for (const selector of [
      ".button",
      ".Gofurs-button",
      ".gofurs",
      ".gofurs-",
      ".gofurs_button",
      ".gofurs-Button",
      ".gofurs-a .row",
      "p.note",
    ]) {
      assert.deepEqual(
        await cssRulesBroken(cssRule(selector, "color: red;")),
        ["selector-class-pattern"],
        selector,
      );
    }
  });

  test("passes a class that does, in lower case, digits and hyphens", async () => {
    for (const selector of [
      ".gofurs-button",
      ".gofurs-stake-row-2",
      ".gofurs-a.gofurs-b:hover > .gofurs-c-9",
      "button",
      "#stake-form",
    ]) {
      assert.deepEqual(
        await cssRulesBroken(cssRule(selector, "color: red;")),
        [],
        selector,
      );
    }
  });

  test("says which class it refused, and what a class starts with", async () => {
    const [report, ...rest] = await cssReportsOf(
      cssRule(".gofurs-a .row", "color: red;"),
    );
    assert.deepEqual(rest, []);
    assert.equal(report?.error, true);
    assert.match(
      report?.message ?? "",
      /^Expected class selector "\.row" to start with gofurs-/,
    );
  });

  test("refuses !important", async () => {
    assert.deepEqual(
      await cssRulesBroken(cssRule(".gofurs-a", "color: red !important;")),
      ["declaration-no-important"],
    );
  });

  test("refuses a comment that tells the formatter to skip code", async () => {
    const word = ["prettier", "ignore"].join("-");
    assert.deepEqual(
      await cssRulesBroken(
        `/* ${word} */\n${cssRule(".gofurs-a", "color: red;")}`,
      ),
      ["comment-word-disallowed-list"],
    );
  });

  test("refuses a name that starts with a digit, whatever it names", async () => {
    for (const [code, rule] of [
      [cssRule(".9a", "color: red;"), "selector-class-pattern"],
      [cssRule("#9a", "color: red;"), "selector-id-pattern"],
      [cssRule("@keyframes 9spin", ...FRAMES), "keyframes-name-pattern"],
      [cssRule(":root", "--9a: 1px;"), "custom-property-pattern"],
      [cssRule("@layer 9base", ...NESTED), "layer-name-pattern"],
      [
        cssRule("@container 9card (min-width: 1px)", ...NESTED),
        "container-name-pattern",
      ],
    ] as const) {
      assert.deepEqual(await cssRulesBroken(code), [rule], code);
    }
  });

  test("refuses an escape for a digit, the one way to start a name with one", async () => {
    const escape = "selector-disallowed-list";
    const inValue = "declaration-property-value-disallowed-list";
    for (const [code, rules] of [
      [
        cssRule(String.raw`.\39 a`, "color: red;"),
        ["selector-class-pattern", escape],
      ],
      [
        cssRule(String.raw`.\000039a`, "color: red;"),
        ["selector-class-pattern", escape],
      ],
      [cssRule(String.raw`.gofurs-\39 a`, "color: red;"), [escape]],
      [
        cssRule(String.raw`#\39 a`, "color: red;"),
        [escape, "selector-id-pattern"],
      ],
      [cssRule(String.raw`[\39 a]`, "color: red;"), [escape]],
      [cssRule(".gofurs-a", String.raw`animation-name: \39 spin;`), [inValue]],
      [cssRule(".gofurs-a", String.raw`grid-area: \39 a;`), [inValue]],
      [
        cssRule(String.raw`@keyframes \39 spin`, ...FRAMES),
        ["keyframes-name-pattern"],
      ],
      [cssRule(String.raw`@layer \39 base`, ...NESTED), ["layer-name-pattern"]],
    ] as const) {
      assert.deepEqual(await cssRulesBroken(code), rules, code);
    }
  });

  test("passes a name that starts with a letter, and a digit that starts no name", async () => {
    for (const code of [
      cssRule(".gofurs-a9", "color: #123456;"),
      cssRule("#a9", "color: red;"),
      cssRule("@keyframes spin9", ...FRAMES),
      cssRule(":root", "--a9: 1px;"),
      cssRule("@layer base", ...NESTED),
      cssRule(".gofurs-a", "container-name: card;"),
      cssRule(".gofurs-a", "margin: 0.5em;", "width: 9px;"),
      /*- An escape for a character that is no digit, in a string. */
      cssRule(".gofurs-a::before", String.raw`content: "\201C";`),
    ]) {
      assert.deepEqual(await cssRulesBroken(code), [], code);
    }
  });
});

describe("the HTML lint (.htmlvalidate.json)", () => {
  test("refuses a class that does not start with gofurs-, each one of a list", async () => {
    for (const markup of [
      '<p class="button">x</p>',
      '<p class="gofurs-a button">x</p>',
      '<p class="Gofurs-a">x</p>',
      '<p class="gofurs-">x</p>',
      '<p class="gofurs-a_b">x</p>',
    ]) {
      assert.deepEqual(
        await htmlRulesBroken(markup),
        ["class-pattern"],
        markup,
      );
    }
  });

  test("refuses a class and an id that start with a digit", async () => {
    assert.deepEqual(await htmlRulesBroken('<p class="9a">x</p>'), [
      "class-pattern",
    ]);
    assert.deepEqual(await htmlRulesBroken('<p id="9a">x</p>'), ["valid-id"]);
  });

  test("refuses a style written on an element", async () => {
    for (const markup of [
      '<p style="color: red">x</p>',
      '<div style="">x</div>',
    ]) {
      assert.deepEqual(
        await htmlRulesBroken(markup),
        ["no-inline-style"],
        markup,
      );
    }
  });

  test("refuses a style element: every style is in the one stylesheet", async () => {
    assert.deepEqual(
      await htmlRulesBroken("<style>p { color: red; }</style><p>x</p>"),
      ["no-style-tag"],
    );
  });

  test("refuses a button that does not say what type it is", async () => {
    assert.deepEqual(await htmlRulesBroken("<button>Stake</button>"), [
      "no-implicit-button-type",
    ]);
  });

  test("leaves none of html-validate's own accessibility checks off", async () => {
    assert.deepEqual(await accessibilityChecksOff(), []);
  });

  test("refuses a button with no words, in a template too", async () => {
    for (const markup of [
      '<button type="button"></button>',
      '<button type="button"><span aria-hidden="true">x</span></button>',
      '<template><button type="button"></button></template>',
    ]) {
      assert.deepEqual(await htmlRulesBroken(markup), ["text-content"], markup);
    }
  });

  test("lets a comment exempt what one template holds, and refuses the comment where every button has words", async () => {
    const exempt =
      "<!-- [html-validate-disable-block text-content: the page code writes the button's words] -->";
    const empty = '<button type="button"></button>';
    assert.deepEqual(
      await htmlRulesBroken(`<template>${exempt}<li>${empty}</li></template>`),
      [],
    );
    assert.deepEqual(
      await htmlRulesBroken(
        `<template>${exempt}${empty}</template><template>${empty}</template>`,
      ),
      ["text-content"],
    );
    assert.deepEqual(
      await htmlRulesBroken(
        `<template>${exempt}<button type="button">Stake</button></template>`,
      ),
      ["no-unused-disable"],
    );
  });

  test("refuses a heading that skips a level", async () => {
    assert.deepEqual(await htmlRulesBroken("<h1>a</h1><h3>b</h3>"), [
      "heading-level",
    ]);
  });

  test("refuses a field with no label", async () => {
    for (const markup of [
      '<input type="text">',
      '<select name="lock"></select>',
      '<textarea name="note"></textarea>',
    ]) {
      assert.deepEqual(
        await htmlRulesBroken(markup),
        ["input-missing-label"],
        markup,
      );
    }
  });

  test("refuses a doctype that is not in lower case", async () => {
    assert.deepEqual(await htmlRulesBroken("<!DOCTYPE html>"), [
      "doctype-style",
    ]);
  });

  test("passes markup that keeps each rule", async () => {
    for (const markup of [
      "<!doctype html>",
      '<p class="gofurs-a9" id="a9">x</p>',
      '<div class="gofurs-a gofurs-b-2">x</div>',
      '<button type="button" class="gofurs-go">Stake</button>',
      '<button type="submit">Stake</button>',
      '<button type="button" aria-label="Close"></button>',
      "<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2>",
      '<label>Amount <input type="text" name="amount"></label>',
      '<label for="amount">Amount</label> <input id="amount" type="text" name="amount">',
      '<input type="text" aria-label="Amount">',
    ]) {
      assert.deepEqual(await htmlRulesBroken(markup), [], markup);
    }
  });
});
