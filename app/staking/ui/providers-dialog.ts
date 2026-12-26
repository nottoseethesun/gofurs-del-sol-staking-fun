/**
 * Settings → History Providers: which services the app reads the
 * chain's past from, in the order it asks them, and how a person
 * changes that list.
 *
 * The list is the person's own, and this browser keeps it
 * (`local-settings.ts`). The app's server is sent it with each request.
 * It checks each new provider and each key, works out the changed list,
 * and says which provider is in use (`lib/rpc/history-providers.ts`).
 * This module shows that, sends the person's changes, and has the
 * browser keep the list that came of them. What is shown never has a
 * provider's address or a key in it.
 *
 * - **The list stays current while the dialog is open.** It is read
 *   again every few seconds, since a check may have ended or a standby
 *   taken over. A row is changed in its place and never drawn anew, so
 *   what a person is typing stays, and so does the focus.
 * - **One change at a time.** A check takes up to some seconds. Until
 *   it is over the buttons say that they are off (`aria-disabled`) and
 *   do nothing. They are not `disabled`, which would drop the focus.
 * - **No tab undoes what another did.** Another tab of this browser may
 *   change the list while a check runs. The change made here is then
 *   let go, and the person is asked to try again.
 * - **What came of a change is said where the person looks.** What is
 *   wrong with a key or an address is told at its field. All else is
 *   told in the dialog's foot, which is always in view. Once the dialog
 *   is closed, it is told as a notice on the page.
 * - **What was typed does not stay.** A field is emptied once its
 *   change is made, and when the dialog closes: it can hold a key.
 *
 * @module
 */
import type { OwnProvider } from "../../../lib/config/own-settings.ts";
import type {
  HistoryProviderView,
  HistoryProvidersView,
  ProvidersChange,
} from "../../../lib/rpc/history-providers.ts";
import {
  API_PATHS,
  type AddProviderBody,
  type OwnBody,
  type ProviderBody,
  type ProviderKeyBody,
} from "../../../lib/staking/api-paths.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { openDialog } from "./dialogs.ts";
import { endpointWords, showDot, type DotWords } from "./endpoint-words.ts";
import { NOT_STORED, type LocalSettings } from "./local-settings.ts";
import { providersLine } from "./log-lines.ts";
import type { Notices } from "./notices.ts";

/** What the dialog uses from the rest of the client. */
export interface ProvidersDeps {
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "along" | "set">;
  /** The client's notices. */
  readonly notices: Pick<Notices, "show">;
  /** Called once the list has changed: the past can be read anew. */
  readonly changed: () => void;
}

/** The dialog, as the page's entry uses it. */
export interface ProvidersDialog {
  /** Reads the list again, for the dot on the menu item. */
  readonly read: () => void;
}

/** What a row shows of a provider. */
export interface RowWords extends DotWords {
  /** Its place in the list, in two words. */
  readonly tag: string;
  /** Whether it waits for the person's key. */
  readonly asksKey: boolean;
  /** Whether it can be put in front. */
  readonly canLead: boolean;
  /** What its last button takes away; `null` when nothing can be. */
  readonly takesAway: "Remove" | "Remove key" | null;
}

/** A change of the list, as a press of a button asks for it. */
interface Change {
  /** Where it is sent, and what is sent. */
  readonly path: string;
  readonly body: AddProviderBody | ProviderKeyBody | ProviderBody;
  /** What is said while it is made. */
  readonly during: string;
  /** What is said once it is made. */
  readonly done: (view: HistoryProvidersView) => string;
  /** Where what is wrong is told: a field, or the dialog's foot. */
  readonly field: Field | null;
}

/** What came of a read of the list, or of a change of it. */
interface Answer {
  /** The list as it now stands. */
  readonly view: HistoryProvidersView;
  /** Whether this browser stored a changed list; `null` for a read. */
  readonly stored: boolean | null;
}

/** A field, with the line that says what is wrong with it. */
interface Field {
  readonly input: HTMLInputElement;
  readonly error: HTMLElement;
}

/** A provider's row in the list. */
interface Row {
  readonly item: HTMLLIElement;
  /** Its buttons, which are off while a change is made. */
  readonly buttons: ReadonlyArray<HTMLButtonElement>;
  readonly key: Field;
  readonly draw: (provider: HistoryProviderView, words: RowWords) => void;
}

/** How often the list is read while the dialog is open, in ms. */
const AGAIN_MS = 3_000;

/** The notice that tells what came of a change once the dialog closed. */
const NOTICE = "history-providers";

/** What is said when the list could not be read. */
const NOT_READ: DotWords = {
  dot: "gofurs-dot-warning",
  says:
    "The app's server did not answer, so the history providers are not " +
    "known.",
};

/** What is said when a change failed with no words of its own. */
const NOT_CHANGED = "That did not work, and nothing was changed.";

/** What is said when another tab changed the list during a change here. */
const CHANGED_ELSEWHERE =
  "The list was changed in another tab of this browser meanwhile, so " +
  "nothing was changed here. Look at the list, and try again.";

/** The status of a change that another one came before. */
const CONFLICT = 409;

/**
 * Finds the provider asked first: the first that lacks nothing.
 *
 * @param view - The list.
 * @returns Its name; `null` when every provider lacks its key.
 */
function leaderOf(view: HistoryProvidersView): string | null {
  return (
    view.providers.find(({ state }) => state !== "needs a key")?.name ?? null
  );
}

/**
 * The gist of the list: which provider the history is read through.
 *
 * @param view - The list, as the server gives it.
 * @returns The dot's class, and a sentence.
 */
export function providersGist(view: HistoryProvidersView): DotWords {
  if (view.holdRemainingMs > 0) {
    const minutes = Math.ceil(view.holdRemainingMs / 60_000);
    return {
      dot: "gofurs-dot-error",
      says:
        "No history provider answers. The app tries them again within " +
        `${minutes === 1 ? "a minute" : `${minutes} minutes`}. Only the ` +
        "history is missing meanwhile.",
    };
  }
  const inUse = view.providers.find(({ state }) => state === "in use");
  if (inUse === undefined) {
    return view.providers.some(({ state }) => state === "unchecked")
      ? { dot: "", says: "The history providers are being checked." }
      : {
          dot: "gofurs-dot-error",
          says: "No history provider can be used now.",
        };
  }
  if (inUse.why !== null) {
    return {
      dot: "gofurs-dot-warning",
      says:
        `The history is read through ${inUse.name}, which fails now. The ` +
        "app keeps trying.",
    };
  }
  const leader = leaderOf(view);
  return leader === null || leader === inUse.name
    ? {
        dot: "gofurs-dot-good",
        says: `The history is read through ${inUse.name}.`,
      }
    : {
        dot: "gofurs-dot-warning",
        says:
          `The history is read through ${inUse.name}, which stands in ` +
          `for ${leader}.`,
      };
}

/**
 * Words a provider's row.
 *
 * @param provider - The provider.
 * @param view - The list it is in.
 * @returns What the row shows, and which of its buttons serve.
 */
export function rowWords(
  provider: HistoryProviderView,
  view: HistoryProvidersView,
): RowWords {
  const asksKey = provider.state === "needs a key";
  const leads = provider.name === leaderOf(view);
  return {
    ...endpointWords(provider),
    tag: asksKey ? "no key yet" : leads ? "first choice" : "standby",
    asksKey,
    canLead: !asksKey && !leads && provider.state !== "other network",
    takesAway:
      provider.kind === "own"
        ? "Remove"
        : provider.kind === "keyed" && !asksKey
          ? "Remove key"
          : null,
  };
}

/**
 * Says what is wrong with a field, or that nothing is.
 *
 * @param field - The field.
 * @param message - What is wrong; empty when nothing is.
 */
function showError(field: Field, message: string): void {
  field.input.setAttribute("aria-invalid", String(message !== ""));
  field.error.textContent = message;
}

/**
 * Brings the rows into the list's order. A row that stands where it
 * belongs is not touched, and one that moves keeps what is in it.
 *
 * @param list - The list.
 * @param items - The rows, in order.
 */
function arrange(list: HTMLElement, items: ReadonlyArray<HTMLLIElement>): void {
  for (const standing of [...list.children]) {
    if (!items.some((item) => item === standing)) {
      standing.remove();
    }
  }
  for (const [at, item] of items.entries()) {
    const standing = list.children[at] ?? null;
    if (standing !== item) {
      list.insertBefore(item, standing);
    }
  }
}

/**
 * Builds the dialog, and makes the Settings item open it.
 *
 * @param deps - What it uses from the rest of the page.
 * @returns The dialog.
 */
export function createProvidersDialog(deps: ProvidersDeps): ProvidersDialog {
  const { settings } = deps;
  const dialog = byId("gofurs-providers", HTMLDialogElement);
  const gist = byId("gofurs-providers-gist", HTMLParagraphElement);
  const list = byId("gofurs-providers-list", HTMLOListElement);
  const said = byId("gofurs-providers-said", HTMLSpanElement);
  const spinner = byId("gofurs-providers-spinner", HTMLSpanElement);
  const dot = byId("gofurs-providers-dot", HTMLSpanElement);
  const dotText = byId("gofurs-providers-dot-text", HTMLSpanElement);
  const add = byId("gofurs-provider-add", HTMLButtonElement);
  const address: Field = {
    input: byId("gofurs-provider-address", HTMLInputElement),
    error: byId("gofurs-provider-error", HTMLParagraphElement),
  };
  const rows = new Map<string, Row>();
  /*- Numbers the rows, for the ids that tie a field to its label. */
  let made = 0;
  /*- Whether a change is being made. */
  let busy = false;
  /*- The one timer: it waits for the next read. */
  let timer: number | null = null;

  const disarm = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const arm = (): void => {
    disarm();
    if (dialog.open) {
      timer = window.setTimeout(read, AGAIN_MS);
    }
  };

  /** Says something in the dialog's foot. */
  const say = (text: string, wrong = false): void => {
    said.classList.toggle("gofurs-field-error", wrong);
    said.textContent = text;
  };

  const showGist = (words: DotWords): void => {
    showDot(dot, words);
    dotText.textContent = ` (${words.says})`;
    /*- A screen reader says the line each time it is written. */
    if (gist.textContent !== words.says) {
      gist.textContent = words.says;
    }
  };

  const setBusy = (now: boolean): void => {
    busy = now;
    setVisible(spinner, now);
    for (const button of [
      add,
      ...[...rows.values()].flatMap(({ buttons }) => buttons),
    ]) {
      button.setAttribute("aria-disabled", String(now));
    }
  };

  /** Empties every field, and takes away what was wrong with it. */
  const clearFields = (): void => {
    for (const field of [
      address,
      ...[...rows.values()].map(({ key }) => key),
    ]) {
      field.input.value = "";
      showError(field, "");
    }
  };

  const createRow = (name: string): Row => {
    made += 1;
    const item = cloneTemplate("gofurs-provider-template", HTMLLIElement);
    const form = part(item, "key-form", HTMLFormElement);
    const label = part(item, "key-label", HTMLLabelElement);
    const hint = part(item, "key-hint", HTMLParagraphElement);
    const page = part(item, "key-page", HTMLAnchorElement);
    const lead = part(item, "lead", HTMLButtonElement);
    const drop = part(item, "drop", HTMLButtonElement);
    const save = part(item, "key-save", HTMLButtonElement);
    const key: Field = {
      input: part(item, "key", HTMLInputElement),
      error: part(item, "key-error", HTMLParagraphElement),
    };
    key.input.id = `gofurs-provider-key-${made}`;
    label.htmlFor = key.input.id;
    hint.id = `${key.input.id}-hint`;
    key.error.id = `${key.input.id}-error`;
    key.input.setAttribute("aria-describedby", `${hint.id} ${key.error.id}`);
    part(item, "name", HTMLSpanElement).textContent = name;
    label.textContent = `Your key to ${name}`;
    page.textContent = `Get a key from ${name}`;
    for (const what of ["lead-what", "drop-what", "key-what"]) {
      part(item, what, HTMLSpanElement).textContent = `: ${name}`;
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      change({
        path: API_PATHS.providerKey,
        body: { name, key: key.input.value },
        during: `Checking your key with ${name}. This can take some seconds.`,
        done: () => `${name} accepted your key.`,
        field: key,
      });
    });
    key.input.addEventListener("input", () => {
      showError(key, "");
    });
    lead.addEventListener("click", () => {
      change({
        path: API_PATHS.firstProvider,
        body: { name },
        during: "Changing the order.",
        done: () => `${name} is now asked first.`,
        field: null,
      });
    });
    drop.addEventListener("click", () => {
      change({
        path: API_PATHS.removeProvider,
        body: { name },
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
      buttons: [lead, drop, save],
      key,
      draw: (provider, words) => {
        showDot(part(item, "dot", HTMLSpanElement), words);
        part(item, "tag", HTMLSpanElement).textContent = words.tag;
        part(item, "state", HTMLParagraphElement).textContent = words.says;
        setVisible(form, words.asksKey);
        if (provider.keyPage !== null) {
          page.href = provider.keyPage;
        }
        setVisible(lead, words.canLead);
        setVisible(drop, words.takesAway !== null);
        part(item, "drop-word", HTMLSpanElement).textContent =
          words.takesAway ?? "";
        setVisible(
          part(item, "actions", HTMLDivElement),
          words.canLead || words.takesAway !== null,
        );
      },
    };
  };

  /**
   * Puts the focus back in the list, once a change took away what had
   * it: on the row it was in, or on the one that has that row's place.
   */
  const keepFocus = (had: HTMLElement, row: Element, at: number): void => {
    if (had.isConnected && had.closest(".gofurs-hidden") === null) {
      had.focus({ preventScroll: true });
      return;
    }
    const next = row.isConnected
      ? row
      : (list.children[at] ?? list.lastElementChild);
    if (next instanceof HTMLElement) {
      next.focus();
    }
  };

  const drawList = (view: HistoryProvidersView): void => {
    const had = document.activeElement;
    const row = had?.closest("li") ?? null;
    const at = row === null ? -1 : [...list.children].indexOf(row);
    const names = new Set(view.providers.map(({ name }) => name));
    for (const name of [...rows.keys()]) {
      if (!names.has(name)) {
        rows.delete(name);
      }
    }
    const items = view.providers.map((provider) => {
      const shown = rows.get(provider.name) ?? createRow(provider.name);
      rows.set(provider.name, shown);
      shown.draw(provider, rowWords(provider, view));
      return shown.item;
    });
    arrange(list, items);
    if (had instanceof HTMLElement && row !== null && at !== -1) {
      keepFocus(had, row, at);
    }
  };

  /**
   * Has this browser keep the changed list, in place of the one it was
   * made from.
   *
   * @param before - What was set when the change was asked for.
   * @param changed - The list that came of it.
   * @returns Whether the browser stored it.
   * @throws {ApiError} When another tab has changed the list meanwhile.
   */
  const keepList = (
    before: OwnBody,
    changed: ReadonlyArray<OwnProvider>,
  ): boolean => {
    const listIn = ({ own }: OwnBody): string =>
      JSON.stringify(own?.historyProviders ?? null);
    if (listIn(settings.along()) !== listIn(before)) {
      throw new ApiError(CHANGED_ELSEWHERE, CONFLICT);
    }
    return settings.set({ historyProviders: changed }) === "kept";
  };

  const reader = latest<Change | null, Answer>({
    tag: "rpc",
    what: "the providers of the chain's past",
    load: async (asked, signal) => {
      const own = settings.along();
      if (asked === null) {
        const view = await postJson<HistoryProvidersView>(
          API_PATHS.providers,
          own,
          signal,
        );
        return { view, stored: null };
      }
      const made = await postJson<ProvidersChange>(
        asked.path,
        { ...asked.body, ...own },
        signal,
      );
      return { view: made.view, stored: keepList(own, made.own) };
    },
    draw: ({ view, stored }, asked) => {
      const write = asked === null ? pageLog.verbose : pageLog.info;
      write(providersLine(view));
      showGist(providersGist(view));
      drawList(view);
      if (asked !== null) {
        setBusy(false);
        if (asked.field !== null) {
          asked.field.input.value = "";
        }
        const done = asked.done(view);
        told(stored === false ? `${done} ${NOT_STORED}` : done, false);
        deps.changed();
      }
      arm();
    },
    fail: (error, asked) => {
      if (asked === null) {
        showGist(NOT_READ);
        arm();
        return;
      }
      setBusy(false);
      const message = error instanceof ApiError ? error.message : NOT_CHANGED;
      if (asked.field !== null && dialog.open) {
        say("");
        showError(asked.field, message);
        asked.field.input.focus();
        /*- The line is below the field, and can be out of view. */
        asked.field.error.scrollIntoView({ block: "nearest" });
      } else {
        told(message, true);
      }
      /*- The list may have changed elsewhere, as in another tab. */
      read();
    },
  });

  /** Tells what came of a change: in the dialog, or on the page. */
  const told = (message: string, wrong: boolean): void => {
    if (dialog.open) {
      say(message, wrong);
      return;
    }
    say("");
    clearFields();
    deps.notices.show(wrong ? "error" : "good", message, NOTICE);
  };

  const read = (): void => {
    disarm();
    /*- A change under way answers with the list as well. */
    if (!busy) {
      void reader.ask(null);
    }
  };

  const change = (asked: Change): void => {
    if (busy) {
      return;
    }
    disarm();
    setBusy(true);
    if (asked.field !== null) {
      showError(asked.field, "");
    }
    say(asked.during);
    void reader.ask(asked);
  };

  byId("gofurs-provider-form", HTMLFormElement).addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      change({
        path: API_PATHS.addProvider,
        body: { address: address.input.value },
        during: "Checking the provider. This can take some seconds.",
        done: (view) =>
          `${leaderOf(view) ?? "The provider"} passed its check, and is now ` +
          "asked first.",
        field: address,
      });
    },
  );
  address.input.addEventListener("input", () => {
    showError(address, "");
  });
  dialog.addEventListener("close", () => {
    disarm();
    if (!busy) {
      say("");
      clearFields();
    }
  });
  byId("gofurs-open-providers", HTMLButtonElement).addEventListener(
    "click",
    () => {
      openDialog(dialog);
      read();
    },
  );

  return { read };
}
