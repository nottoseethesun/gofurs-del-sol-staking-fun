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
 *   do nothing, and no row can be moved. They are not `disabled`, which
 *   would drop the focus.
 * - **A move is quick, and holds nothing up.** The row stays where the
 *   person put it while the server works out the new list. A second
 *   move takes the place of the first. Any other change waits until the
 *   move is over (`change-turns.ts`). When a move fails, the row goes
 *   back.
 * - **No change undoes what came after it.** Another tab of this browser
 *   may change the list while a check runs, and the person may clear the
 *   settings. The change is then let go, and the person is asked to try
 *   again.
 * - **What came of a change is said where the person looks.** What is
 *   wrong with a key or an address is told at its field. All else is
 *   told in the dialog's foot, which is always in view. Once the dialog
 *   is closed, it is told as a notice on the page.
 * - **What was typed does not stay.** A field is emptied once its
 *   change is made, and when the dialog closes: it can hold a key.
 *
 * `spec/settings.pml` checks the changes in every order of events.
 *
 * @module
 */
import type { OwnProvider } from "../../../lib/config/own-settings.ts";
import type {
  HistoryProviderView,
  HistoryProvidersView,
  ProvidersChange,
} from "../../../lib/rpc/history-providers.ts";
import { ranked } from "../../../lib/rpc/ranked.ts";
import {
  API_PATHS,
  type AddProviderBody,
  type OwnBody,
  type ProviderBody,
  type ProviderKeyBody,
  type ProviderOrderBody,
} from "../../../lib/staking/api-paths.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import { byId, setVisible, within } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { createRankList } from "../../../lib/ui/rank-list.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { createChangeTurns } from "./change-turns.ts";
import { openDialog, whileOpen } from "./dialogs.ts";
import {
  GIVEN_UP,
  nameMoves,
  showDot,
  type DotWords,
} from "./endpoint-words.ts";
import { NOT_STORED, type LocalSettings } from "./local-settings.ts";
import { providersLine } from "./log-lines.ts";
import type { Notices } from "./notices.ts";
import {
  askedOf,
  movedWords,
  providersGist,
  rowWords,
  type RowWords,
} from "./providers-words.ts";
import { createSaidLine } from "./said-line.ts";

/** What the dialog uses from the rest of the client. */
export interface ProvidersDeps {
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "along" | "clearings" | "replaceList">;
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

/** A change of the list, as a press of a button asks for it. */
interface Change {
  /** Where it is sent, and what is sent. */
  readonly path: string;
  readonly body:
    AddProviderBody | ProviderKeyBody | ProviderOrderBody | ProviderBody;
  /** Whether it moves a row, which needs no check. */
  readonly isMove: boolean;
  /** What is said while it is made; empty for one that is quick. */
  readonly during: string;
  /** What is said once it is made. */
  readonly done: (view: HistoryProvidersView) => string;
  /** Where what is wrong is told: a field, or the dialog's foot. */
  readonly field: Field | null;
}

/** A change that the person has asked for. */
interface AskedChange extends Change {
  /** How often the settings had been cleared by then. */
  readonly clearings: number;
}

/** What came of a read of the list, or of a change of it. */
interface Answer {
  /** The list as it now stands. */
  readonly view: HistoryProvidersView;
  /** What a change made, and of what; `null` for a read. */
  readonly made: {
    /** What its request brought along. */
    readonly along: OwnBody;
    /** The list that came of it, for this browser to store. */
    readonly own: ReadonlyArray<OwnProvider>;
  } | null;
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

/** What is said of a change that something else came before. */
const CHANGED_MEANWHILE =
  "The list was changed or your settings were cleared meanwhile, so this " +
  "changed nothing. Look at the list, and try again.";

/** The status of a change that another one came before. */
const CONFLICT = 409;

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
  const said = createSaidLine(byId("gofurs-providers-said", HTMLSpanElement));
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
  const turns = createChangeTurns<AskedChange>();
  /*- The list as the server last told it; none yet. */
  let told: HistoryProvidersView | null = null;

  const showGist = (words: DotWords): void => {
    showDot(dot, words);
    dotText.textContent = ` (${words.says})`;
    /*- A screen reader says the line each time it is written. */
    if (gist.textContent !== words.says) {
      gist.textContent = words.says;
    }
  };

  /** Says whether another change can be asked for now. */
  const markTurns = (): void => {
    const isOff = turns.areOver();
    setVisible(spinner, isOff);
    for (const button of [
      add,
      ...[...rows.values()].flatMap(({ buttons }) => buttons),
    ]) {
      button.setAttribute("aria-disabled", String(isOff));
    }
    rank.allow(!isOff);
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
    nameMoves(item, name);
    for (const what of ["drop-what", "key-what"]) {
      part(item, what, HTMLSpanElement).textContent = `: ${name}`;
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      change({
        path: API_PATHS.providerKey,
        body: { name, key: key.input.value },
        isMove: false,
        during: `Checking your key with ${name}. This can take some seconds.`,
        done: () => `${name} accepted your key.`,
        field: key,
      });
    });
    key.input.addEventListener("input", () => {
      showError(key, "");
    });
    drop.addEventListener("click", () => {
      change({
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
        showDot(part(item, "dot", HTMLSpanElement), words);
        part(item, "tag", HTMLSpanElement).textContent = words.tag;
        part(item, "state", HTMLParagraphElement).textContent = words.says;
        setVisible(form, words.asksKey);
        if (provider.keyPage !== null) {
          page.href = provider.keyPage;
        }
        part(item, "drop-word", HTMLSpanElement).textContent =
          words.takesAway ?? "";
        setVisible(
          part(item, "actions", HTMLDivElement),
          words.takesAway !== null,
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
    rank.show(items);
    if (had instanceof HTMLElement && row !== null && at !== -1) {
      keepFocus(had, row, at);
    }
  };

  /**
   * Has this browser store the list that came of a change.
   *
   * @param asked - The change.
   * @param made - What came of it.
   * @returns Whether the browser stored it.
   * @throws {ApiError} When something else came before it.
   */
  const keepList = (
    { clearings }: AskedChange,
    { along, own }: NonNullable<Answer["made"]>,
  ): boolean => {
    const outcome = settings.replaceList({ along, clearings }, own);
    if (outcome === null) {
      throw new ApiError(CHANGED_MEANWHILE, CONFLICT);
    }
    return outcome === "kept";
  };

  const reader = latest<AskedChange | null, Answer>({
    tag: "rpc",
    what: "the providers of the chain's past",
    load: async (asked, signal) => {
      const along = settings.along();
      if (asked === null) {
        const view = await postJson<HistoryProvidersView>(
          API_PATHS.providers,
          along,
          signal,
        );
        return { view, made: null };
      }
      const { view, own } = await postJson<ProvidersChange>(
        asked.path,
        { ...asked.body, ...along },
        signal,
      );
      return { view, made: { along, own } };
    },
    draw: ({ view, made }, asked) => {
      /*- Stored here, and not as the answer comes in: only the answer to
          the latest ask is drawn. So a move that a newer one replaced
          stores nothing. */
      const isStored = asked === null || made === null || keepList(asked, made);
      const write = asked === null ? pageLog.verbose : pageLog.info;
      write(providersLine(view));
      showGist(providersGist(view));
      told = view;
      drawList(view);
      if (asked === null) {
        again.arm();
        return;
      }
      const next = turns.end();
      markTurns();
      if (asked.field !== null) {
        asked.field.input.value = "";
      }
      const done = asked.done(view);
      tell(asked, isStored ? done : `${done} ${NOT_STORED}`);
      deps.changed();
      if (next === null) {
        again.arm();
      } else {
        begin(next);
      }
    },
    fail: (error, asked) => {
      if (asked === null) {
        showGist(NOT_READ);
        again.arm();
        return;
      }
      const next = turns.end();
      markTurns();
      /*- A row that was moved goes back at once. The server may not
          answer the read below either. */
      if (told !== null) {
        drawList(told);
      }
      const message = error instanceof ApiError ? error.message : NOT_CHANGED;
      if (asked.field !== null && dialog.open) {
        said.say("");
        showError(asked.field, message);
        asked.field.input.focus();
        /*- The line is below the field, and can be out of view. */
        asked.field.error.scrollIntoView({ block: "nearest" });
      } else {
        tellWrong(message);
      }
      if (next === null) {
        /*- The list may have changed elsewhere, as in another tab. */
        read();
      } else {
        begin(next);
      }
    },
  });

  /** Tells on the page what came of a change made in a closed dialog. */
  const tellOnPage = (kind: "error" | "good", message: string): void => {
    said.say("");
    clearFields();
    deps.notices.show(kind, message, NOTICE);
  };

  const tell = (asked: Change, message: string): void => {
    if (!dialog.open) {
      tellOnPage("good", message);
    } else if (asked.isMove) {
      said.sayAfterMove(message);
    } else {
      said.say(message);
    }
  };

  const tellWrong = (message: string): void => {
    if (dialog.open) {
      said.say(message, true);
    } else {
      tellOnPage("error", message);
    }
  };

  const read = (): void => {
    again.disarm();
    /*- A change under way answers with the list as well. */
    if (turns.underWay() === null) {
      void reader.ask(null);
    }
  };
  const again = whileOpen(dialog, read);

  /** Asks the server for the change whose turn it is. */
  const begin = (asked: AskedChange): void => {
    again.disarm();
    if (asked.field !== null) {
      showError(asked.field, "");
    }
    said.say(asked.during);
    void reader.ask(asked);
  };

  /** Takes a change that the person asks for. */
  const change = (asked: Change): void => {
    const pressed = { ...asked, clearings: settings.clearings() };
    const turn = turns.take(pressed);
    if (turn === "now") {
      begin(pressed);
    } else if (turn === "later") {
      said.say(asked.during);
    }
    markTurns();
  };

  /** Asks for the order a person made, and shows it meanwhile. */
  const reorder = (
    moved: HTMLLIElement,
    items: ReadonlyArray<HTMLLIElement>,
  ): void => {
    const nameOf = (item: HTMLLIElement): ReadonlyArray<string> =>
      [...rows].filter(([, row]) => row.item === item).map(([name]) => name);
    const names = items.flatMap(nameOf);
    const [name] = nameOf(moved);
    if (told !== null) {
      drawList({ ...told, providers: ranked(told.providers, names) });
    }
    change({
      path: API_PATHS.orderProviders,
      body: { names },
      isMove: true,
      during: "",
      done: (view) => movedWords(name ?? "The provider", view),
      field: null,
    });
  };

  const rank = createRankList({
    list,
    scroller: within(dialog, ".gofurs-dialog-body", HTMLDivElement),
    moved: reorder,
    givenUp: () => {
      said.say(GIVEN_UP);
    },
  });

  byId("gofurs-provider-form", HTMLFormElement).addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      change({
        path: API_PATHS.addProvider,
        body: { address: address.input.value },
        isMove: false,
        during: "Checking the provider. This can take some seconds.",
        done: (view) =>
          `${askedOf(view)[0] ?? "The provider"} passed its check, and is ` +
          "now asked first.",
        field: address,
      });
    },
  );
  address.input.addEventListener("input", () => {
    showError(address, "");
  });
  dialog.addEventListener("close", () => {
    again.disarm();
    rank.letGo();
    if (turns.underWay() === null) {
      said.say("");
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
