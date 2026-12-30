/**
 * The steps of Settings → History Providers: how the list is read, and
 * how a change of it goes, from the press of a button until the person
 * is told what came of it.
 *
 * This module draws nothing. The dialog (`providers-dialog.ts`) hands it
 * what shows the list and says a sentence ({@link ProvidersShown}).
 *
 * - **A list of the person's own is checked when there is a reason.** The
 *   app holds such a list only for the request that brings it
 *   (`lib/chain/past-lists.ts`). So a read of it has the providers
 *   checked, which takes some seconds, and requests of each of them. It
 *   is read as the dialog opens, after a change, and as the chain's past
 *   is asked for, which shares the check. It is not read by a timer.
 * - **One change at a time.** A check takes up to some seconds. Another
 *   change that is asked for meanwhile is turned down, with a word.
 * - **A move is quick, and holds nothing up.** The list is shown in the
 *   new order while the server works it out. A second move takes the
 *   place of the first. Any other change waits until the move is over
 *   (`change-turns.ts`). When a move fails, the list is shown as it was.
 * - **No change undoes a clearing.** The person may clear the settings
 *   while a check runs. The change is then let go, and the person is asked
 *   to try again.
 * - **What came of each change is said.** What is wrong with a key or an
 *   address is told at its field, as long as that holds what was sent.
 *   The words of a move that another change waited for are said together
 *   with those of the other, which would take their place.
 * - **What a person types meanwhile stays.** A field is emptied once its
 *   change is made, unless something else is typed in it by then.
 *
 * `spec/settings.pml` checks the changes in every order of events.
 *
 * @module
 */
import type { OwnProvider } from "../../../lib/config/own-settings.ts";
import type {
  HistoryProvidersView,
  ProvidersChange,
} from "../../../lib/rpc/history-providers.ts";
import { ranked } from "../../../lib/rpc/ranked.ts";
import {
  API_PATHS,
  type AddProviderBody,
  type ProviderBody,
  type ProviderKeyBody,
  type ProviderOrderBody,
  type ProvidersBody,
} from "../../../lib/staking/api-paths.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { createChangeTurns } from "./change-turns.ts";
import type { OpenReads } from "./dialogs.ts";
import { unreadWords, type DotWords } from "./endpoint-words.ts";
import { NOT_STORED, type LocalSettings } from "./local-settings.ts";
import { providersLine } from "./log-lines.ts";
import { movedWords, providersGist } from "./providers-words.ts";

/** A field, as far as a change that sends its text uses it. */
export interface ChangeField {
  /** What it holds now. */
  readonly text: () => string;
  /** Empties it. */
  readonly empty: () => void;
  /**
   * Says what is wrong with it; empty when nothing is.
   *
   * @returns Whether the person is at the field, and so sees it.
   */
  readonly wrong: (message: string) => boolean;
}

/** A change of the list, as a press of a button asks for it. */
export interface ProviderChange {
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
  /** The field whose text is sent; `null` for none. */
  readonly field: ChangeField | null;
}

/** What came of a change, as it is said. */
export interface ChangeWords {
  /** One sentence or more; empty when a field says it. */
  readonly text: string;
  /** Whether it says that something went wrong. */
  readonly isWrong: boolean;
  /** Whether a row was moved just now. */
  readonly isMove: boolean;
}

/** Where the list is shown, and where a person is told of a change. */
export interface ProvidersShown {
  /** Whether the dialog is open. */
  readonly isOpen: () => boolean;
  /** Shows how the providers stand as a whole. */
  readonly gist: (words: DotWords) => void;
  /** Shows the list. */
  readonly list: (view: HistoryProvidersView) => void;
  /** Shows whether another change can be asked for now. */
  readonly allow: (isAllowed: boolean) => void;
  /** Says in the dialog's foot what goes on; empty for nothing. */
  readonly say: (text: string, isWrong?: boolean) => void;
  /** Tells what came of a change: in the foot, or on the page. */
  readonly tell: (words: ChangeWords) => void;
  /** Empties every field, and takes away what was wrong with it. */
  readonly emptyFields: () => void;
  /** The next read of the list, while the dialog is open. */
  readonly again: OpenReads;
}

/** What the steps use from the rest of the client. */
export interface ProviderChangesDeps {
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "along" | "clearings" | "set">;
  /** Where all of it is shown. */
  readonly shown: ProvidersShown;
  /** Called once the list has changed: the past can be read anew. */
  readonly changed: () => void;
}

/** The steps. */
export interface ProviderChanges {
  /** Reads the list again, and has one of the person's own checked. */
  readonly read: () => void;
  /** Reads the list again, unless it is one of the person's own. */
  readonly keepCurrent: () => void;
  /** Takes a change that the person asks for. */
  readonly change: (asked: ProviderChange) => void;
  /**
   * Takes a move of a row, and shows the list in its new order at once.
   *
   * @param name - The provider that was moved.
   * @param names - Every provider, in the new order.
   */
  readonly move: (name: string, names: ReadonlyArray<string>) => void;
  /** The dialog was closed. */
  readonly closed: () => void;
}

/** A change that the person has asked for. */
interface AskedChange extends ProviderChange {
  /** How often the settings had been cleared by then. */
  readonly clearings: number;
  /** What its field held by then; `null` without a field. */
  readonly sent: string | null;
}

/** What came of a read of the list, or of a change of it. */
interface Answer {
  /** The list as it now stands. */
  readonly view: HistoryProvidersView;
  /** What came of a change, for this browser to store; `null` for a read. */
  readonly own: ReadonlyArray<OwnProvider> | null;
}

/** What is said when a change failed with no words of its own. */
const NOT_CHANGED = "That did not work, and nothing was changed.";

/** What is said of a change that a clearing of the settings came before. */
const CLEARED_MEANWHILE =
  "Your settings were cleared meanwhile, so this changed nothing. Look at " +
  "the list, and try again.";

/** What is said to a change that is asked for while another is made. */
const ONE_AT_A_TIME = "One change at a time, please.";

/** The status of a change that a clearing came before. */
const CONFLICT = 409;

/**
 * Joins sentences.
 *
 * @param sentences - The sentences; an empty one is left out.
 * @returns One text.
 */
function joined(...sentences: ReadonlyArray<string>): string {
  return sentences.filter((sentence) => sentence !== "").join(" ");
}

/**
 * Builds the steps.
 *
 * @param deps - What they use from the rest of the client.
 * @returns The steps, with nothing read yet.
 */
export function createProviderChanges(
  deps: ProviderChangesDeps,
): ProviderChanges {
  const { settings, shown } = deps;
  const turns = createChangeTurns<AskedChange>();
  /*- The list as the server last told it; none yet. */
  let told: HistoryProvidersView | null = null;
  /*- What is said while the change under way, or the one that waits for
      it, is made. */
  let during = "";
  /*- What came of a move that another change waited for. It is said with
      what comes of the other. */
  let ofMove: ChangeWords | null = null;

  const showTurns = (): void => {
    shown.allow(!turns.areOver());
  };

  /** Shows the list as the server told it. */
  const show = (view: HistoryProvidersView): void => {
    shown.gist(providersGist(view));
    told = view;
    shown.list(view);
  };

  /**
   * Has this browser store the list that came of a change.
   *
   * @param asked - The change.
   * @param own - The list.
   * @returns Whether the browser stored it.
   * @throws {ApiError} When the settings were cleared after it was asked
   *   for.
   */
  const keepList = (
    { clearings }: AskedChange,
    own: ReadonlyArray<OwnProvider>,
  ): boolean => {
    if (settings.clearings() !== clearings) {
      throw new ApiError(CLEARED_MEANWHILE, CONFLICT);
    }
    return settings.set({ historyProviders: own }) === "kept";
  };

  /** Whether the list is one of the person's own. */
  const isOwn = (): boolean =>
    settings.along().own?.historyProviders !== undefined;

  /** Asks for the list, and how its providers stand. */
  const ask = async (
    check: boolean,
    signal: AbortSignal,
  ): Promise<HistoryProvidersView> => {
    const body: ProvidersBody = { check, ...settings.along() };
    return postJson<HistoryProvidersView>(API_PATHS.providers, body, signal);
  };

  const reader = latest<AskedChange | null, Answer>({
    tag: "rpc",
    what: "the providers of the chain's past",
    load: async (asked, signal) => {
      if (asked === null) {
        /*- The list is there at once, before its first check is over. */
        if (isOwn() && told === null) {
          show(await ask(false, signal));
        }
        return { view: await ask(isOwn(), signal), own: null };
      }
      const along = settings.along();
      return await postJson<ProvidersChange>(
        asked.path,
        { ...asked.body, ...along },
        signal,
      );
    },
    draw: ({ view, own }, asked) => {
      /*- Stored here, and not as the answer comes in: only the answer to
          the latest ask is drawn. So a move that a newer one replaced
          stores nothing. */
      const isStored = asked === null || own === null || keepList(asked, own);
      const write = asked === null ? pageLog.verbose : pageLog.info;
      write(providersLine(view));
      show(view);
      if (asked === null) {
        shown.again.arm();
        return;
      }
      if (asked.field !== null && asked.field.text() === asked.sent) {
        asked.field.empty();
      }
      const isLast = ended(asked, {
        text: joined(asked.done(view), isStored ? "" : NOT_STORED),
        isWrong: false,
      });
      deps.changed();
      if (isLast) {
        read();
      }
    },
    fail: (error, asked) => {
      if (asked === null) {
        shown.gist(unreadWords("The history providers are", error));
        shown.again.arm();
        return;
      }
      /*- A row that was moved goes back at once. The server may not
          answer the read below either. */
      if (told !== null) {
        shown.list(told);
      }
      const text = error instanceof ApiError ? error.message : NOT_CHANGED;
      if (ended(asked, { text, isWrong: true })) {
        /*- The settings may have been cleared. */
        read();
      }
    },
  });

  /**
   * Ends the change under way: says what came of it, or begins the one
   * that waited for it.
   *
   * @param asked - The change.
   * @param came - What came of it.
   * @returns Whether no other change waited for it.
   */
  const ended = (
    asked: AskedChange,
    came: Pick<ChangeWords, "isWrong" | "text">,
  ): boolean => {
    const next = turns.end();
    showTurns();
    const words: ChangeWords = { ...came, isMove: asked.isMove };
    if (next !== null) {
      ofMove = words;
      begin(next);
      return false;
    }
    const before = ofMove;
    ofMove = null;
    const isAtField = words.isWrong && toldAtField(asked, words.text);
    shown.tell({
      text: joined(before?.text ?? "", isAtField ? "" : words.text),
      isWrong: before?.isWrong === true || (words.isWrong && !isAtField),
      isMove: words.isMove,
    });
    return true;
  };

  /**
   * Tells at a change's field what is wrong with what was sent from it.
   *
   * @returns Whether the person sees it there.
   */
  const toldAtField = (
    { field, sent }: AskedChange,
    message: string,
  ): boolean =>
    field !== null &&
    shown.isOpen() &&
    field.text() === sent &&
    field.wrong(message);

  /** Asks the server for the change whose turn it is. */
  const begin = (asked: AskedChange): void => {
    shown.again.disarm();
    asked.field?.wrong("");
    ({ during } = asked);
    shown.say(joined(ofMove?.text ?? "", during), ofMove?.isWrong);
    void reader.ask(asked);
  };

  const read = (): void => {
    shown.again.disarm();
    /*- A change under way answers with the list as well. */
    if (turns.underWay() === null) {
      void reader.ask(null);
    }
  };

  const change = (asked: ProviderChange): void => {
    const pressed: AskedChange = {
      ...asked,
      clearings: settings.clearings(),
      sent: asked.field?.text() ?? null,
    };
    const turn = turns.take(pressed);
    if (turn === "now") {
      begin(pressed);
    } else if (turn === "later") {
      ({ during } = pressed);
      shown.say(during);
    } else {
      shown.say(joined(ONE_AT_A_TIME, during));
    }
    showTurns();
  };

  return {
    read,
    keepCurrent: () => {
      if (!isOwn()) {
        read();
      }
    },
    change,
    move: (name, names) => {
      if (told !== null && !turns.areOver()) {
        shown.list({ ...told, providers: ranked(told.providers, names) });
      }
      change({
        path: API_PATHS.orderProviders,
        body: { names },
        isMove: true,
        during: "",
        done: (view) => movedWords(name, view),
        field: null,
      });
    },
    closed: () => {
      if (turns.underWay() === null) {
        shown.say("");
        shown.emptyFields();
      }
    },
  };
}
