/**
 * Tests of how a change of the history providers goes, step by step
 * (`app/staking/ui/provider-changes.ts`): what waits for what, what this
 * browser stores and when, and what the person is told.
 *
 * The app's server answers when a test says so (`page-requests.ts`). So a
 * test can have another change, another tab, or a clearing of the
 * settings come in between. The browser's store is made up
 * (`page-kept.ts`), with the page's own settings over it. What the dialog
 * would show is written down, line by line.
 *
 * `spec/settings.pml` checks the same steps in every order of events.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import {
  createLocalSettings,
  type LocalSettings,
} from "../app/staking/ui/local-settings.ts";
import {
  createProviderChanges,
  type ChangeField,
  type ProviderChange,
  type ProviderChanges,
} from "../app/staking/ui/provider-changes.ts";
import type { OwnProvider } from "../lib/config/own-settings.ts";
import type {
  HistoryProvidersView,
  ProvidersChange,
} from "../lib/rpc/history-providers.ts";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  madeUpStore,
  type MadeUpStore,
  type MadeUpStoreOptions,
} from "./helpers/page-kept.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";
import {
  pageHeld,
  pageServed,
  type PageRequest,
} from "./helpers/page-requests.ts";

/** A key to an rpc service, which no log line may have. */
const KEY = "a-made-up-key-of-a-person";

/** What the server says of a change that it turns down. */
const REFUSED = "Two did not accept that key.";

/** A dialog's field, and what a test does to it. */
interface TypedField extends ChangeField {
  /** Types a text in place of what it holds. */
  readonly type: (text: string) => void;
  /** Whether the person is at it. */
  isNear: boolean;
}

/** The steps, on no page. */
interface Bench {
  readonly changes: ProviderChanges;
  readonly settings: LocalSettings;
  readonly browser: MadeUpStore;
  readonly field: TypedField;
  /** The dialog. */
  readonly dialog: { isOpen: boolean };
  /** What was shown and said, a line each, since it was last taken. */
  readonly shown: () => ReadonlyArray<string>;
  /** Each request the page sent. */
  readonly sent: ReadonlyArray<PageRequest>;
  /** Answers the request that has waited longest. */
  readonly answer: (body: unknown, status?: number) => Promise<void>;
}

/**
 * Makes a list, as the server tells it.
 *
 * @param names - The providers' names, in their order.
 * @returns The list. Its first one is in use.
 */
function listOf(...names: ReadonlyArray<string>): HistoryProvidersView {
  return {
    holdRemainingMs: 0,
    providers: names.map((name, at) => ({
      name,
      kind: "own",
      state: at === 0 ? "in use" : "standby",
      keyPage: null,
      why: null,
    })),
  };
}

/**
 * Makes the server's answer to a change.
 *
 * @param names - The providers' names, in the order that came of it.
 * @returns The answer: the list, and what this browser is to store.
 */
function changedTo(...names: ReadonlyArray<string>): ProvidersChange {
  return { own: ownOf(...names), view: listOf(...names) };
}

/**
 * Makes a person's own list, with a key in it.
 *
 * @param names - The providers' names, in their order.
 * @returns The list, as this browser stores it.
 */
function ownOf(...names: ReadonlyArray<string>): ReadonlyArray<OwnProvider> {
  return names.map((name) => ({ name, key: KEY }));
}

/**
 * Makes a field on no page.
 *
 * @param said - Takes what is told at it.
 * @returns The field, empty, with the person at it.
 */
function typedField(said: Array<string>): TypedField {
  let text = "";
  const field: TypedField = {
    isNear: true,
    type: (typed) => {
      text = typed;
    },
    text: () => text,
    empty: () => {
      text = "";
      said.push("the field is emptied");
    },
    wrong: (message) => {
      if (message !== "") {
        said.push(`at the field: ${message}`);
      }
      return field.isNear;
    },
  };
  return field;
}

/**
 * Runs a test's work with the steps, once the list was read.
 *
 * @param work - The work.
 * @param options - How the browser's store behaves.
 */
async function withBench(
  work: (bench: Bench) => Promise<void>,
  options: MadeUpStoreOptions = {},
): Promise<void> {
  const held = pageHeld();
  await pageServed(held.server, async (sent) => {
    let lines: Array<string> = [];
    const browser = madeUpStore(options);
    const settings = createLocalSettings(browser.store);
    const said: Array<string> = [];
    const field = typedField(said);
    const note = (line: string): void => {
      lines.push(...said.splice(0), line);
    };
    const dialog = { isOpen: true };
    const changes = createProviderChanges({
      settings,
      changed: () => {
        note("the past is read anew");
      },
      shown: {
        isOpen: () => dialog.isOpen,
        gist: ({ says }) => {
          note(`gist: ${says}`);
        },
        list: ({ providers }) => {
          note(`list: ${providers.map(({ name }) => name).join(", ")}`);
        },
        allow: (isAllowed) => {
          note(isAllowed ? "on" : "off");
        },
        say: (text, isWrong) => {
          note(`foot: ${isWrong === true ? "WRONG " : ""}${text}`);
        },
        tell: ({ text, isWrong }) => {
          note(`told: ${isWrong ? "WRONG " : ""}${text}`);
        },
        emptyFields: () => {
          note("every field is emptied");
        },
        again: {
          arm: () => {
            note("read again soon");
          },
          disarm: () => undefined,
        },
      },
    });
    const answer: Bench["answer"] = async (body, status) => {
      held.answer(body, status);
      await settleAll();
    };
    changes.read();
    await answer(listOf("One", "Two", "Three"));
    lines = [];
    await work({
      changes,
      settings,
      browser,
      field,
      dialog,
      shown: () => {
        const taken = [...lines, ...said.splice(0)];
        lines = [];
        return taken;
      },
      sent,
      answer,
    });
  });
}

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
    await withBench(async (bench) => {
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
        "read again soon",
      ]);
      assert.equal(field.text(), "");
    });
  });

  test("leaves what the person has typed in its field meanwhile", async () => {
    await withBench(async ({ changes, field, answer }) => {
      field.type(KEY);
      changes.change(keyChange(field));
      field.type("something else");
      await answer(changedTo("Two"));
      assert.equal(field.text(), "something else");
    });
  });

  test("that fails is told at its field, and nothing is stored", async () => {
    await withBench(async ({ changes, browser, field, shown, answer }) => {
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
    await withBench(async ({ changes, field, shown, answer }) => {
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
      await withBench(async ({ changes, dialog, field, shown, answer }) => {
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
    await withBench(async ({ changes, field, shown, sent, answer }) => {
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

  test("is let go when the settings were cleared, or another tab set another list, before the answer came", async () => {
    const other = { historyProviders: ownOf("Four") };
    for (const between of [
      ({ settings }: Bench) => settings.clear(),
      ({ browser }: Bench) => {
        browser.emptyElsewhere();
      },
      ({ browser }: Bench) => {
        browser.put(other);
      },
    ]) {
      await withBench(async (bench) => {
        const { changes, browser, field, shown, answer } = bench;
        field.type(KEY);
        changes.change(keyChange(field));
        between(bench);
        const before = browser.held();
        shown();
        await answer(changedTo("Two"));
        assert.deepEqual(browser.held(), before);
        const lines = shown().join("\n");
        assert.match(lines, /at the field: The list was changed or your set/);
        assert.doesNotMatch(lines, /Two accepted|read anew/);
      });
    }
  });

  test("that the browser did not store holds in this tab, and the person is told so", async () => {
    await withBench(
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
    await withBench(async ({ changes, browser, shown, sent, answer }) => {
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
    await withBench(async ({ changes, shown, sent, answer }) => {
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
    await withBench(async ({ changes, browser, shown, answer }) => {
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
    await withBench(async ({ changes, browser, shown, sent, answer }) => {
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
    await withBench(async ({ changes, shown, answer }) => {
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
    await withBench(async ({ changes, field, shown, answer }) => {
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
  test("is not read while a change is under way, whose answer has it as well", async () => {
    await withBench(async ({ changes, sent, answer }) => {
      changes.change(REMOVAL);
      const count = sent.length;
      changes.read();
      assert.equal(sent.length, count);
      await answer(changedTo("One", "Two"));
      changes.read();
      assert.equal(sent.length, count + 1);
    });
  });

  test("that cannot be read is said to be unknown, with the reason, and is read again soon", async () => {
    await withBench(async ({ changes, shown, answer }) => {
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
    await withBench(async ({ changes, field, shown, answer }) => {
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
