/**
 * Test helper: the steps by which the page reads and changes the list of
 * the history providers (`app/staking/ui/provider-changes.ts`), on no
 * page.
 *
 * The app's server answers when a test says so (`page-requests.ts`). The
 * browser's store is made up (`page-kept.ts`), with the page's own
 * settings over it. What the dialog would show is written down, line by
 * line.
 *
 * @module
 */
import {
  createLocalSettings,
  type LocalSettings,
} from "../../app/staking/ui/local-settings.ts";
import {
  createProviderChanges,
  type ChangeField,
  type ProviderChanges,
} from "../../app/staking/ui/provider-changes.ts";
import type { OwnProvider } from "../../lib/config/own-settings.ts";
import type {
  HistoryProvidersView,
  ProvidersChange,
} from "../../lib/rpc/history-providers.ts";
import { settleAll } from "./fake-clock.ts";
import {
  madeUpStore,
  type MadeUpStore,
  type MadeUpStoreOptions,
} from "./page-kept.ts";
import { pageHeld, pageServed, type PageRequest } from "./page-requests.ts";

/** A key to an rpc service, which no log line may have. */
export const KEY = "a-made-up-key-of-a-person";

/** A dialog's field, and what a test does to it. */
export interface TypedField extends ChangeField {
  /** Types a text in place of what it holds. */
  readonly type: (text: string) => void;
  /** Whether the person is at it. */
  isNear: boolean;
}

/** The steps, on no page. */
export interface ChangesBench {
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
export function listOf(...names: ReadonlyArray<string>): HistoryProvidersView {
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
export function changedTo(...names: ReadonlyArray<string>): ProvidersChange {
  return { own: ownOf(...names), view: listOf(...names) };
}

/**
 * Makes a person's own list, with a key in it.
 *
 * @param names - The providers' names, in their order.
 * @returns The list, as this browser stores it.
 */
export function ownOf(
  ...names: ReadonlyArray<string>
): ReadonlyArray<OwnProvider> {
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
export async function withChanges(
  work: (bench: ChangesBench) => Promise<void>,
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
    const answer: ChangesBench["answer"] = async (body, status) => {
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
