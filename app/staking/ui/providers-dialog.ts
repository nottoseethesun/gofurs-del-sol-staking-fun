/**
 * Settings → History Providers: which services the app reads the
 * chain's past from, in the order it asks them, and how a person
 * changes that list. They rank the providers by dragging them up and
 * down (`lib/ui/rank-list.ts`).
 *
 * The list is the person's own, and this browser keeps it
 * (`local-settings.ts`). The app's server is sent it with each request.
 * It checks each new provider and each key, works out the changed list,
 * and says which provider is in use (`lib/rpc/history-providers.ts`).
 * This module shows that, and takes the person's presses. How a change
 * then goes, step by step, is in `provider-changes.ts`. What is shown
 * never has a provider's address or a key in it.
 *
 * - **The list stays current while the dialog is open.** It is read
 *   again every few seconds, since a check may have ended or a standby
 *   taken over. A list of the person's own is checked as the dialog opens,
 *   and after each change (`provider-changes.ts`). A row is changed in its
 *   place and never drawn anew, so what a person is typing stays, and so
 *   does the focus.
 * - **One change at a time.** Until a check is over, the buttons say that
 *   they are off (`aria-disabled`), and a press only says that one change
 *   is made at a time. They are not `disabled`, which would drop the
 *   focus. No row can be moved meanwhile.
 * - **What came of a change is said where the person looks.** What is
 *   wrong with a key or an address is told at its field, and in the
 *   dialog's foot as well when the person is not at that field by then.
 *   All else is told in the foot, which is always in view. Once the dialog
 *   is closed, it is told as a notice on the page.
 * - **What was typed does not stay.** A field is emptied once its
 *   change is made, and when the dialog closes: it can hold a key.
 *
 * @module
 */
import type {
  HistoryProviderView,
  HistoryProvidersView,
} from "../../../lib/rpc/history-providers.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import { byId, setVisible, within } from "../../../lib/ui/dom.ts";
import { createRankList } from "../../../lib/ui/rank-list.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { openDialog, whileOpen } from "./dialogs.ts";
import { createEndpointRow, namesOf } from "./endpoint-row.ts";
import { GIVEN_UP, createGist } from "./endpoint-words.ts";
import type { LocalSettings } from "./local-settings.ts";
import type { Notices } from "./notices.ts";
import {
  createProviderChanges,
  type ChangeField,
  type ChangeWords,
  type ProviderChanges,
} from "./provider-changes.ts";
import { askedOf, rowWords, type RowWords } from "./providers-words.ts";
import { createSaidLine } from "./said-line.ts";

/** What the dialog uses from the rest of the client. */
export interface ProvidersDeps {
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "along" | "clearings" | "set">;
  /** The client's notices. */
  readonly notices: Pick<Notices, "show">;
  /** Called once the list has changed: the past can be read anew. */
  readonly changed: () => void;
}

/** The dialog, as the page's entry uses it. */
export type ProvidersDialog = Pick<ProviderChanges, "keepCurrent" | "read">;

/** A provider's row in the list. */
interface Row {
  readonly item: HTMLLIElement;
  /** Its buttons, which are off while a change is made. */
  readonly buttons: ReadonlyArray<HTMLButtonElement>;
  readonly key: ChangeField;
  readonly draw: (provider: HistoryProviderView, words: RowWords) => void;
  /** Whether one of its controls is shown, as it was last drawn. */
  readonly shows: (control: Element) => boolean;
}

/** The notice that tells what came of a change once the dialog closed. */
const NOTICE = "history-providers";

/**
 * Makes a field out of its input and the line that says what is wrong.
 *
 * @param dialog - The dialog it is in.
 * @param input - The input.
 * @param error - The line below it.
 * @returns The field. What is wrong is taken away as soon as the person
 *   types.
 */
function fieldOf(
  dialog: HTMLDialogElement,
  input: HTMLInputElement,
  error: HTMLElement,
): ChangeField {
  const show = (message: string): void => {
    input.setAttribute("aria-invalid", String(message !== ""));
    error.textContent = message;
  };
  input.addEventListener("input", () => {
    show("");
  });
  return {
    text: () => input.value,
    empty: () => {
      input.value = "";
      show("");
    },
    wrong: (message) => {
      show(message);
      /*- The focus is never taken from where the person is by now. */
      const at = document.activeElement;
      const isNear =
        at === null ||
        at === document.body ||
        at === dialog ||
        input.form?.contains(at) === true;
      if (message !== "" && isNear) {
        input.focus();
        /*- The line is below the field, and can be out of view. */
        error.scrollIntoView({ block: "nearest" });
      }
      return isNear;
    },
  };
}

/**
 * Builds the dialog, and makes the Settings item open it.
 *
 * @param deps - What it uses from the rest of the page.
 * @returns The dialog.
 */
export function createProvidersDialog(deps: ProvidersDeps): ProvidersDialog {
  const dialog = byId("gofurs-providers", HTMLDialogElement);
  const list = byId("gofurs-providers-list", HTMLOListElement);
  const said = createSaidLine(byId("gofurs-providers-said", HTMLSpanElement));
  const spinner = byId("gofurs-providers-spinner", HTMLSpanElement);
  const add = byId("gofurs-provider-add", HTMLButtonElement);
  const address = fieldOf(
    dialog,
    byId("gofurs-provider-address", HTMLInputElement),
    byId("gofurs-provider-error", HTMLParagraphElement),
  );
  const rows = new Map<string, Row>();
  /*- The rows' elements, in the order they were last drawn in. */
  let drawn: ReadonlyArray<HTMLLIElement> = [];
  /*- Numbers the rows, for the ids that tie a field to its label. */
  let made = 0;

  const createRow = (name: string): Row => {
    made += 1;
    const { item, say } = createEndpointRow(name);
    const form = cloneTemplate("gofurs-provider-key-template", HTMLFormElement);
    const actions = cloneTemplate(
      "gofurs-provider-actions-template",
      HTMLDivElement,
    );
    item.append(form, actions);
    /*- The row takes the focus when what had it is gone. */
    item.tabIndex = -1;
    const label = part(form, "key-label", HTMLLabelElement);
    const hint = part(form, "key-hint", HTMLParagraphElement);
    const page = part(form, "key-page", HTMLAnchorElement);
    const save = part(form, "key-save", HTMLButtonElement);
    const input = part(form, "key", HTMLInputElement);
    const error = part(form, "key-error", HTMLParagraphElement);
    const drop = part(actions, "drop", HTMLButtonElement);
    const dropWord = part(actions, "drop-word", HTMLSpanElement);
    input.id = `gofurs-provider-key-${made}`;
    label.htmlFor = input.id;
    hint.id = `${input.id}-hint`;
    error.id = `${input.id}-error`;
    input.setAttribute("aria-describedby", `${hint.id} ${error.id}`);
    label.textContent = `Your Key to ${name}`;
    page.textContent = `Get a Key From ${name}`;
    for (const what of ["drop-what", "key-what"]) {
      part(item, what, HTMLSpanElement).textContent = `: ${name}`;
    }
    const key = fieldOf(dialog, input, error);
    /*- What the row was last drawn with; nothing yet. */
    let shown: Pick<RowWords, "asksKey" | "takesAway"> = {
      asksKey: false,
      takesAway: null,
    };

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      changes.change({
        path: API_PATHS.providerKey,
        body: { name, key: key.text() },
        isMove: false,
        during: `Checking your key with ${name}. This can take some seconds.`,
        done: () => `${name} accepted your key.`,
        field: key,
      });
    });
    drop.addEventListener("click", () => {
      changes.change({
        path: API_PATHS.removeProvider,
        body: { name },
        isMove: false,
        during: `Removing ${name}.`,
        done: (view) =>
          view.providers.some((provider) => provider.name === name)
            ? `Your key to ${name} was removed.`
            : `${name} was removed.`,
        field: null,
      });
    });

    return {
      item,
      buttons: [drop, save],
      key,
      draw: (provider, words) => {
        shown = words;
        say(words, words.tag);
        setVisible(form, words.asksKey);
        if (provider.keyPage !== null) {
          page.href = provider.keyPage;
        }
        dropWord.textContent = words.takesAway ?? "";
        setVisible(actions, words.takesAway !== null);
      },
      shows: (control) =>
        control === drop
          ? shown.takesAway !== null
          : !form.contains(control) || shown.asksKey,
    };
  };

  /**
   * Puts the focus back in the list, once a change took away what had
   * it: on the row it was in, or on the one that has that row's place.
   */
  const keepFocus = (had: HTMLElement, at: number, row: Element): void => {
    const now = [...rows.values()].find(({ item }) => item === row);
    if (now?.shows(had) === true) {
      had.focus({ preventScroll: true });
      return;
    }
    (now?.item ?? drawn[at] ?? drawn.at(-1))?.focus();
  };

  const drawList = (view: HistoryProvidersView): void => {
    const had = document.activeElement;
    const at = drawn.findIndex((item) => item.contains(had));
    const row = drawn[at];
    const names = new Set(view.providers.map(({ name }) => name));
    for (const name of [...rows.keys()]) {
      if (!names.has(name)) {
        rows.delete(name);
      }
    }
    drawn = view.providers.map((provider) => {
      const shown = rows.get(provider.name) ?? createRow(provider.name);
      rows.set(provider.name, shown);
      shown.draw(provider, rowWords(provider, view));
      return shown.item;
    });
    rank.show(drawn);
    if (had instanceof HTMLElement && row !== undefined) {
      keepFocus(had, at, row);
    }
  };

  const emptyFields = (): void => {
    for (const field of [
      address,
      ...[...rows.values()].map(({ key }) => key),
    ]) {
      field.empty();
    }
  };

  const tell = ({ text, isWrong, isMove }: ChangeWords): void => {
    if (!dialog.open) {
      said.say("");
      emptyFields();
      deps.notices.show(isWrong ? "error" : "good", text, NOTICE);
    } else if (isMove && !isWrong) {
      said.sayAfterMove(text);
    } else {
      said.say(text, isWrong);
    }
  };

  const changes = createProviderChanges({
    settings: deps.settings,
    changed: deps.changed,
    shown: {
      isOpen: () => dialog.open,
      gist: createGist({
        line: byId("gofurs-providers-gist", HTMLParagraphElement),
        dot: byId("gofurs-providers-dot", HTMLSpanElement),
        dotText: byId("gofurs-providers-dot-text", HTMLSpanElement),
      }),
      list: drawList,
      allow: (isAllowed) => {
        setVisible(spinner, !isAllowed);
        for (const button of [
          add,
          ...[...rows.values()].flatMap(({ buttons }) => buttons),
        ]) {
          button.setAttribute("aria-disabled", String(!isAllowed));
        }
        rank.allow(isAllowed);
      },
      say: said.say,
      tell,
      emptyFields,
      again: whileOpen(dialog, () => {
        changes.keepCurrent();
      }),
    },
  });

  const rank = createRankList({
    list,
    scroller: within(dialog, ".gofurs-dialog-body", HTMLDivElement),
    moved: (moved, items) => {
      const [name] = namesOf(rows, [moved]);
      changes.move(name ?? "The provider", namesOf(rows, items));
    },
    givenUp: () => {
      said.say(GIVEN_UP);
    },
  });

  byId("gofurs-provider-form", HTMLFormElement).addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      changes.change({
        path: API_PATHS.addProvider,
        body: { address: address.text() },
        isMove: false,
        during: "Checking the provider. This can take some seconds.",
        done: (view) =>
          `${askedOf(view)[0] ?? "The provider"} passed its check, and is ` +
          "now asked first.",
        field: address,
      });
    },
  );
  dialog.addEventListener("close", () => {
    rank.letGo();
    changes.closed();
  });
  byId("gofurs-open-providers", HTMLButtonElement).addEventListener(
    "click",
    () => {
      openDialog(dialog);
      changes.read();
    },
  );

  return changes;
}
