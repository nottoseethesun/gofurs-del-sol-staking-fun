/**
 * Tests of the place in the client's HTML that holds the settings the
 * client starts with (`withSettings` of `lib/config/settings-block.ts`).
 *
 * The build fills the place, and the server fills it again as it serves
 * the HTML. A browser reads what is there as text, up to the first thing
 * that looks like the element's end. So no setting's text may look like
 * one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SETTINGS_BLOCK, withSettings } from "../lib/config/settings-block.ts";
import { settingsIn } from "./helpers/page-built.ts";

/** What stands before the settings in the tests' HTML. */
const BEFORE = `<head><script type="application/json" id="${SETTINGS_BLOCK}">`;

/** What stands after them. */
const AFTER = `</script><script src="/app.js"></script></head>`;

describe("withSettings", () => {
  test("writes the settings in the place of whatever the block holds, and leaves the rest as it is", () => {
    const settings = { network: "Test Network", refreshMs: 5 };
    for (const held of ["{}", "\n      {}\n    ", '{"network":"Another"}']) {
      assert.equal(
        withSettings(BEFORE + held + AFTER, settings),
        `${BEFORE}{"network":"Test Network","refreshMs":5}${AFTER}`,
      );
    }
  });

  test("fills a place it filled before, and leaves nothing of what was there", () => {
    const once = withSettings(BEFORE + AFTER, { one: 1, longer: "a text" });
    const twice = withSettings(once, { two: 2 });
    assert.deepEqual(settingsIn(once), { one: 1, longer: "a text" });
    assert.deepEqual(settingsIn(twice), { two: 2 });
    assert.equal(twice, `${BEFORE}{"two":2}${AFTER}`);
  });

  test("no text of a setting can end the block, and each is read back as it was", () => {
    const settings = {
      label: "</script><script>alert(1)</script>",
      other: "<!-- <script> & \\u003c \"quoted\" $& $1 'single'",
    };
    const html = withSettings(BEFORE + AFTER, settings);
    assert.equal(html.split("<script").length, 3);
    assert.equal(html.split("</script>").length, 3);
    assert.deepEqual(settingsIn(html), settings);
  });

  test("refuses HTML with no place for the settings", () => {
    const refused = {
      message: "the client's HTML has no place for its settings",
    };
    const without = [
      "",
      AFTER,
      `<script type="application/json" id="another">{}</script>`,
      `${BEFORE}{}`,
    ];
    for (const html of without) {
      assert.throws(() => withSettings(html, {}), refused);
    }
  });
});
