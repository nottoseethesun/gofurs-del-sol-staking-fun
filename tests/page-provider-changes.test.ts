/**
 * Tests of how a change of the history providers goes, step by step
 * (`app/staking/ui/provider-changes.ts`): what waits for what, what this
 * browser stores and when, and what the person is told.
 *
 * The steps are the page's own, on no page
 * (`helpers/page-provider-changes.ts`). The app's server answers when a test
 * says so. So a test can have another change, or a clearing of the
 * settings, come in between.
 *
 * `spec/settings.pml` checks the same steps in every order of events.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import type {
  ChangeField,
  ProviderChange,
} from "../app/staking/ui/provider-changes.ts";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import type { MadeUpStore } from "./helpers/page-kept.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";
import {
  KEY,
  changedTo,
  listOf,
  ownOf,
  withChanges,
  type ChangesBench,
} from "./helpers/page-provider-changes.ts";

/** What the server says of a change that it turns down. */
const REFUSED = "Two did not accept that key.";

/**
 * Makes the change that sends a key, as a press of Save asks for it.
 *
 * @param field - The field the key is typed in.
 * @returns The change.
 */
function keyChange(field: ChangeField): ProviderChange {
  return {
    path: API_PATHS.providerKey,
    body: { name: "Two", key: field.text() },
    isMove: false,
    during: "Checking your key with Two.",
    done: () => "Two accepted your key.",
    field,
  };
}

/** The change that removes a provider. */
const REMOVAL: ProviderChange = {
  path: API_PATHS.removeProvider,
  body: { name: "Three" },
  isMove: false,
  during: "Removing Three.",
  done: () => "Three was removed.",
  field: null,
};

/** What the page logs in the test that runs. */
let logged: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  logged = pageLogged();
});

afterEach(() => {
  const said = logged.map(({ line }) => line).join("\n");
  assert.ok(!said.includes(KEY), said);
  mock.restoreAll();
});

describe("a change that is checked", () => {
  test("is sent with what is set, stored as it is answered, and told of", async () => {
    await withChanges(async (bench) => {
      const { changes, settings, field, shown, sent, answer } = bench;
      settings.set({ rpcOrder: ["B", "A"] });
      field.type(KEY);
      changes.change(keyChange(field));
      assert.deepEqual(shown(), ["foot: Checking your key with Two.", "off"]);
      assert.deepEqual(sent.at(-1)?.body, {
        name: "Two",
        key: KEY,
        own: { rpcOrder: ["B", "A"] },
      });
      assert.equal(settings.current().historyProviders, undefined);
      await answer(changedTo("Two", "One"));
      assert.deepEqual(settings.current(), {
        rpcOrder: ["B", "A"],
        historyProviders: ownOf("Two", "One"),
      });
      assert.deepEqual(shown(), [
        "gist: The history is read through Two.",
        "list: Two, One",
        "the field is emptied",
        "on",
        "told: Two accepted your key.",
        "the past is read anew",
      ]);
      assert.equal(field.text(), "");
    });
  });

  test("is followed by a read of the list, which has its providers checked", async () => {
    await withChanges(async ({ changes, settings, shown, sent, answer }) => {
      changes.change(REMOVAL);
      await answer(changedTo("Two", "One"));
      shown();
      assert.equal(sent.at(-1)?.line, `POST ${API_PATHS.providers}`);
      assert.deepEqual(sent.at(-1)?.body, {
        check: true,
        own: settings.current(),
      });
      await answer(listOf("Two", "One"));
      assert.deepEqual(shown(), [
        "gist: The history is read through Two.",
        "list: Two, One",
        "read again soon",
      ]);
    });
  });

  test("leaves what the person has typed in its field meanwhile", async () => {
    await withChanges(async ({ changes, field, answer }) => {
      field.type(KEY);
      changes.change(keyChange(field));
      field.type("something else");
      await answer(changedTo("Two"));
      assert.equal(field.text(), "something else");
    });
  });

  test("that fails is told at its field, and nothing is stored", async () => {
    await withChanges(async ({ changes, browser, field, shown, answer }) => {
      field.type(KEY);
      changes.change(keyChange(field));
      shown();
      await answer({ error: REFUSED }, 422);
      assert.deepEqual(shown(), [
        "list: One, Two, Three",
        "on",
        `at the field: ${REFUSED}`,
        "told: ",
      ]);
      assert.equal(field.text(), KEY, "the person can mend it");
      assert.equal(browser.held(), null);
      await answer(listOf("One", "Two"));
      assert.equal(shown().at(-1), "read again soon", "the list is read anew");
    });
  });

  test("that fails is told in the foot too, when the person is elsewhere by then", async () => {
    await withChanges(async ({ changes, field, shown, answer }) => {
      field.type(KEY);
      changes.change(keyChange(field));
      field.isNear = false;
      shown();
      await answer({ error: REFUSED }, 422);
      assert.deepEqual(shown().slice(2), [
        `at the field: ${REFUSED}`,
        `told: WRONG ${REFUSED}`,
      ]);
    });
  });

  test("that fails is told in the foot alone, when its field holds something else by then, or the dialog is closed", async () => {
    for (const [typed, isOpen] of [
      ["something else", true],
      [KEY, false],
    ] as const) {
      await withChanges(async ({ changes, dialog, field, shown, answer }) => {
        field.type(KEY);
        changes.change(keyChange(field));
        field.type(typed);
        dialog.isOpen = isOpen;
        shown();
        await answer({ error: REFUSED }, 422);
        assert.deepEqual(shown().slice(2), [`told: WRONG ${REFUSED}`]);
      });
    }
  });

  test("turns down whatever is asked for meanwhile, with a word: nothing of it is sent", async () => {
    await withChanges(async ({ changes, field, shown, sent, answer }) => {
      field.type(KEY);
      changes.change(keyChange(field));
      shown();
      const count = sent.length;
      const busy =
        "foot: One change at a time, please. Checking your key with Two.";
      changes.change(REMOVAL);
      changes.move("Two", ["Two", "One", "Three"]);
      changes.read();
      assert.deepEqual(shown(), [busy, "off", busy, "off"]);
      assert.equal(sent.length, count);
      await answer(changedTo("Two"));
      assert.ok(shown().includes("told: Two accepted your key."));
    });
  });

  test("is let go when the settings were cleared before the answer came, also when something was set since", async () => {
    for (const between of [
      ({ settings }: ChangesBench) => {
        settings.clear();
      },
      ({ settings }: ChangesBench) => {
        settings.clear();
        settings.set({ usdPriceMinutes: 60 });
      },
    ]) {
      await withChanges(async (bench) => {
        const { changes, browser, field, shown, answer } = bench;
        field.type(KEY);
        changes.change(keyChange(field));
        between(bench);
        const before = browser.held();
        shown();
        await answer(changedTo("Two"));
        assert.deepEqual(browser.held(), before);
        const lines = shown().join("\n");
        assert.match(lines, /at the field: Your settings were cleared mean/);
        assert.doesNotMatch(lines, /Two accepted|read anew/);
      });
    }
  });

  test("is stored whatever another tab set or cleared meanwhile: each tab runs by itself", async () => {
    for (const elsewhere of [
      (browser: MadeUpStore) => {
        browser.put({ usdPriceMinutes: 60, historyProviders: ownOf("Four") });
      },
      (browser: MadeUpStore) => {
        browser.empty();
      },
    ]) {
      await withChanges(async ({ changes, browser, field, shown, answer }) => {
        field.type(KEY);
        changes.change(keyChange(field));
        elsewhere(browser);
        const before = browser.held() ?? {};
        await answer(changedTo("Two"));
        assert.deepEqual(browser.held(), {
          ...before,
          historyProviders: ownOf("Two"),
        });
        assert.ok(shown().includes("told: Two accepted your key."));
      });
    }
  });

  test("that the browser did not store holds in this tab, and the person is told so", async () => {
    await withChanges(
      async ({ changes, settings, field, shown, answer }) => {
        field.type(KEY);
        changes.change(keyChange(field));
        await answer(changedTo("Two"));
        assert.deepEqual(settings.current().historyProviders, ownOf("Two"));
        const told = shown().find((line) => line.startsWith("told: "));
        assert.match(told ?? "", /^told: Two accepted your key\. This browser/);
      },
      { ends: () => "refused" },
    );
  });
});

describe("a move of a row", () => {
  test("shows the new order at once, and stores it as it is answered", async () => {
    await withChanges(async ({ changes, browser, shown, sent, answer }) => {
      changes.move("Three", ["Three", "One", "Two"]);
      assert.deepEqual(shown(), ["list: Three, One, Two", "foot: ", "on"]);
      assert.deepEqual(sent.at(-1)?.body, { names: ["Three", "One", "Two"] });
      assert.equal(browser.held(), null);
      await answer(changedTo("Three", "One", "Two"));
      assert.deepEqual(browser.held(), {
        historyProviders: ownOf("Three", "One", "Two"),
      });
      assert.ok(shown().includes("told: Three is now asked first."));
    });
  });

  test("goes back when it fails, and the list is read again", async () => {
    await withChanges(async ({ changes, shown, sent, answer }) => {
      changes.move("Three", ["Three", "One", "Two"]);
      shown();
      await answer({ error: "Try again." }, 409);
      assert.deepEqual(shown(), [
        "list: One, Two, Three",
        "on",
        "told: WRONG Try again.",
      ]);
      assert.equal(sent.at(-1)?.line, `POST ${API_PATHS.providers}`);
    });
  });

  test("takes the place of the move before it, whose answer is dropped", async () => {
    await withChanges(async ({ changes, browser, shown, answer }) => {
      changes.move("Three", ["Three", "One", "Two"]);
      changes.move("Two", ["Two", "Three", "One"]);
      shown();
      await answer(changedTo("Three", "One", "Two"));
      assert.equal(browser.held(), null);
      assert.deepEqual(shown(), []);
      await answer(changedTo("Two", "Three", "One"));
      assert.deepEqual(browser.held(), {
        historyProviders: ownOf("Two", "Three", "One"),
      });
    });
  });

  test("has another change wait until it is over: that one is made from the list the move left", async () => {
    await withChanges(async ({ changes, browser, shown, sent, answer }) => {
      changes.move("Three", ["Three", "One", "Two"]);
      shown();
      changes.change(REMOVAL);
      assert.deepEqual(shown(), ["foot: Removing Three.", "off"]);
      const count = sent.length;
      await answer(changedTo("Three", "One", "Two"));
      assert.equal(sent.length, count + 1);
      assert.deepEqual(sent.at(-1)?.body, {
        name: "Three",
        own: { historyProviders: ownOf("Three", "One", "Two") },
      });
      assert.deepEqual(shown().slice(2, 4), [
        "off",
        "foot: Three is now asked first. Removing Three.",
      ]);
      await answer(changedTo("One", "Two"));
      assert.deepEqual(browser.held(), {
        historyProviders: ownOf("One", "Two"),
      });
      assert.ok(
        shown().includes("told: Three is now asked first. Three was removed."),
      );
    });
  });

  test("that fails is told of, also when another change waited for it", async () => {
    await withChanges(async ({ changes, shown, answer }) => {
      changes.move("Three", ["Three", "One", "Two"]);
      changes.change(REMOVAL);
      shown();
      await answer({ error: "The move failed." }, 409);
      assert.ok(
        shown().includes("foot: WRONG The move failed. Removing Three."),
      );
      await answer(changedTo("One", "Two"));
      assert.ok(
        shown().includes("told: WRONG The move failed. Three was removed."),
      );
    });
  });

  test("that fails is told of, also when the change that waited for it fails at its field", async () => {
    await withChanges(async ({ changes, field, shown, answer }) => {
      field.type(KEY);
      changes.move("Three", ["Three", "One", "Two"]);
      changes.change(keyChange(field));
      await answer({ error: "The move failed." }, 409);
      shown();
      await answer({ error: REFUSED }, 422);
      assert.deepEqual(shown().slice(2), [
        `at the field: ${REFUSED}`,
        "told: WRONG The move failed.",
      ]);
    });
  });
});

describe("the list", () => {
  /** What the browser of these tests holds: a list of the person's own. */
  const OWN = { historyProviders: ownOf("One", "Two", "Three") };

  test("is not read while a change is under way, whose answer has it as well", async () => {
    await withChanges(async ({ changes, sent, answer }) => {
      changes.change(REMOVAL);
      const count = sent.length;
      changes.read();
      changes.keepCurrent();
      assert.equal(sent.length, count);
      await answer({ error: REFUSED }, 422);
      assert.equal(sent.length, count + 1);
    });
  });

  test("that the app shows to a person who set none is read with no check of its own, also as the dialog keeps it current", async () => {
    await withChanges(async ({ changes, sent }) => {
      changes.read();
      changes.keepCurrent();
      assert.deepEqual(
        sent.map(({ body }) => body),
        [{ check: false }, { check: false }, { check: false }],
      );
    });
  });

  test("of the person's own is shown at once as it is first read, and then again once its providers are checked", async () => {
    await withChanges(
      async ({ changes, shown, sent, answer }) => {
        const checked = { check: true, own: OWN };
        assert.deepEqual(
          sent.map(({ body }) => body),
          [{ check: false, own: OWN }, checked],
        );
        await answer(listOf("One", "Two", "Three"));
        assert.deepEqual(shown(), [
          "gist: The history is read through One.",
          "list: One, Two, Three",
          "read again soon",
        ]);
        changes.read();
        assert.equal(sent.length, 3);
        assert.deepEqual(sent.at(-1)?.body, checked);
      },
      { held: OWN },
    );
  });

  test("of the person's own is asked for nothing by the dialog that keeps the list current: a check is requests of each provider", async () => {
    await withChanges(
      async ({ changes, sent, answer }) => {
        await answer(listOf("One", "Two", "Three"));
        const count = sent.length;
        changes.keepCurrent();
        assert.equal(sent.length, count);
      },
      { held: OWN },
    );
  });

  test("that cannot be read is said to be unknown, with the reason, and is read again soon", async () => {
    await withChanges(async ({ changes, shown, answer }) => {
      changes.read();
      await answer({ error: "Not now." }, 503);
      assert.deepEqual(shown(), [
        "gist: The history providers are not known. Not now.",
        "read again soon",
      ]);
    });
  });
});

describe("a dialog that is closed", () => {
  test("holds nothing that was typed, once no change is under way", async () => {
    await withChanges(async ({ changes, field, shown, answer }) => {
      changes.closed();
      assert.deepEqual(shown(), ["foot: ", "every field is emptied"]);
      field.type(KEY);
      changes.change(keyChange(field));
      shown();
      changes.closed();
      assert.deepEqual(shown(), [], "the change under way still needs it");
      await answer(changedTo("Two"));
      assert.equal(field.text(), "");
    });
  });
});
