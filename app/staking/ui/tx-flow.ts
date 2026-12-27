/**
 * Which transaction the page follows, and what it does with it: an
 * action's request, the wallet's signature, and the news of it until
 * the network has settled it.
 *
 * The server is the record (`lib/chain/tx-tracker.ts`). The page asks
 * it to prepare a transaction, has the wallet sign what comes back,
 * hands the signed bytes over, and then only listens. News reaches
 * the page two ways: a wait the server holds open until the
 * transaction changes, and the transaction every overview carries.
 * The two cross, so the page keeps these rules, which
 * `spec/pages.pml` checks in every order of events:
 *
 * - **One request for one click.** While an action's request runs, no
 *   other is sent ({@link TxFlow.held}).
 * - **Never older news over newer.** A state of the transaction is
 *   taken only when its version is higher than the one shown.
 * - **Take up, and ask again, in one step.** As the page takes up a
 *   transaction it prepared, it asks for the overview again at once.
 *   An overview asked before is dropped by that, so it cannot bring
 *   back the transaction before.
 * - **News of another transaction is dropped.** The wait for one that
 *   the page no longer follows is ended, and its late answer ignored.
 * - **Only the page that prepared it asks unasked.** A transaction the
 *   page merely learns of, from another tab or after a reload, waits
 *   for its Sign button.
 * - **A wallet signs only its own.** An action confirmed for a wallet
 *   that is no longer the one connected is not prepared. When the
 *   wallet changes while a transaction is prepared, that transaction is
 *   declined, unsigned.
 *
 * What the person did in the wallet always reaches the server: an
 * approval is handed over even when the page has moved on, and a
 * refusal is recorded. Signed bytes are kept until the server has
 * them, and handed over again if the app did not answer. The wallet
 * is never asked to sign the same transaction twice. When it could not
 * sign, the card says why, and the person can have it asked again.
 *
 * Each step is a line of the page's log, tagged `[tx]`, whether it went
 * well or not. The bytes of a transaction are in none of them.
 *
 * @module
 */
import { base64Of, bytesOfBase64 } from "../../../lib/base64.ts";
import type { TxView } from "../../../lib/chain/tx-tracker.ts";
import { messageOf, reasonOf } from "../../../lib/error-message.ts";
import {
  API_PATHS,
  txPath,
  type SignedBody,
  type StakeActionBody,
  type StakeBody,
} from "../../../lib/staking/api-paths.ts";
import {
  ApiError,
  getJson,
  isAbort,
  logFailed,
  postJson,
} from "../../../lib/ui/api.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { elide } from "./format.ts";
import type { LocalSettings } from "./local-settings.ts";
import { txLine } from "./log-lines.ts";
import type { Notices } from "./notices.ts";
import type { TxLocal } from "./tx-panel.ts";
import { isRejection, type Wallets } from "./wallets.ts";

/** A path that prepares a transaction. */
export type PreparePath = (typeof API_PATHS)["stake" | "claim" | "unstake"];

/** What the flow uses from the rest of the page. */
export interface TxFlowDeps {
  /** What the person set: each request brings the rpc order along. */
  readonly settings: Pick<LocalSettings, "orderAlong">;
  /** The page's notices. */
  readonly notices: Notices;
  /** The browser wallet. */
  readonly wallets: Pick<Wallets, "address" | "sign">;
  /** Draws the transaction the page follows; `null` for none. */
  readonly draw: (view: TxView | null, local: TxLocal) => void;
  /** Told when the page starts, and stops, preparing a transaction. */
  readonly preparing: (on: boolean) => void;
  /** Says in the transaction's card why none was prepared. */
  readonly refused: (why: string) => void;
  /** Moves the focus to the transaction's card. */
  readonly focus: () => void;
  /** Asks for the overview again, at once. */
  readonly refresh: () => void;
  /**
   * Told once a transaction has landed, failed or expired, and whether
   * this page prepared it.
   */
  readonly settled: (view: TxView, own: boolean) => void;
  /** Told when what holds an action may have changed. */
  readonly heldChanged: () => void;
}

/** The page's handling of its transaction. */
export interface TxFlow {
  /** Why no action can be taken now; `null` when one can. */
  readonly held: () => string | null;
  /**
   * Prepares a transaction, takes it up, and asks the wallet to sign.
   *
   * @param path - The action's path.
   * @param body - The action.
   */
  readonly prepare: (
    path: PreparePath,
    body: StakeBody | StakeActionBody,
  ) => Promise<void>;
  /** Takes the transaction an overview's answer carries. */
  readonly learn: (view: TxView | null) => void;
  /** The connected wallet changed. */
  readonly walletChanged: () => void;
  /** The Sign button: asks the wallet, or hands kept bytes over. */
  readonly sign: () => void;
  /** The Cancel button: declines the transaction, unsigned. */
  readonly cancel: () => void;
}

/** The transaction the page follows. */
interface Followed {
  readonly view: TxView;
  /** Whether this page prepared it. */
  readonly own: boolean;
  /** Ends the wait for its news. */
  readonly watch: AbortController;
  /** Whether the app has stopped answering that wait. */
  readonly silent: boolean;
  /** Why the wallet did not sign it, in words; `null` for nothing. */
  readonly unsigned: string | null;
}

/** How long the page waits before it asks a silent app again, in ms. */
const RETRY_MS = 3_000;

/** The first status of an answer that turns a request down. */
const REFUSED = 400;

/** The first status of an answer that the server itself failed at. */
const FAILED = 500;

/** The pause after an answer that held no news, in milliseconds. */
const NO_NEWS_MS = 500;

/** What holds an action while another's request runs. */
const PREPARING = "A transaction is being prepared.";

/** What holds an action while a transaction is being sent. */
const ON_ITS_WAY =
  "A transaction is on its way. Its progress is under Your Transaction.";

/** What the card says when the app stops answering its wait. */
const SILENT =
  "The app's server is not answering, so this may be out of date. The " +
  "app keeps asking it. A transaction that was sent is settled by the " +
  "network either way.";

/** What the page says when the app forgot the transaction. */
const FORGOTTEN =
  "The app no longer remembers the transaction this tab was following. " +
  "It may have been restarted. Your Stakes shows what the network holds.";

/**
 * What the page says when the app forgot a transaction whose signed bytes
 * it may never have been given.
 */
const FORGOTTEN_SIGNED =
  "The app was started again, and no longer knows the transaction you " +
  "signed. This tab lets it go, and nothing more is sent. If Your Stakes " +
  "shows no change in the next two minutes, nothing came of it, and you " +
  "can start again.";

/** What the page says when the wallet changed before the request. */
const WALLET_CHANGED_BEFORE =
  "The wallet changed while you were asked to confirm, so no transaction " +
  "was prepared. The header shows the wallet that is connected now.";

/** What the page says when the wallet changed during a request. */
const WALLET_CHANGED =
  "The wallet changed while the transaction was being prepared, so it " +
  "was dropped unsigned. Nothing was sent.";

/** What the page says when the person said no in the wallet. */
const DECLINED =
  "You declined the transaction in your wallet. Nothing was sent.";

/** What the page says when signed bytes could not be handed over. */
const NOT_HANDED =
  "The signed transaction could not be handed to the app, which is not " +
  "answering. It is kept in this tab: once the app answers, press the " +
  "button under Your Transaction to hand it over. Nothing is signed twice.";

/**
 * Waits, unless the signal ends the wait first.
 *
 * @param ms - How long.
 * @param signal - Ends the wait early.
 */
async function pause(ms: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Puts two texts into one, each a sentence or more. A wallet's own words
 * can lack the full stop.
 *
 * @param first - The first.
 * @param second - The second; empty for none.
 * @returns The text.
 */
function inOne(first: string, second: string): string {
  const ended = /[.!?…]$/.test(first.trimEnd()) ? first.trimEnd() : `${first}.`;
  return `${ended} ${second}`.trimEnd();
}

/**
 * Whether a state is one the network settled.
 *
 * @param view - The transaction.
 * @returns `true` once it has landed, failed or expired.
 */
function isSettled(view: TxView): boolean {
  return (
    view.state === "landed" ||
    view.state === "failed" ||
    view.state === "expired"
  );
}

/**
 * Builds the page's handling of its transaction.
 *
 * @param deps - What it uses from the rest of the page.
 * @returns The handling.
 */
export function createTxFlow(deps: TxFlowDeps): TxFlow {
  const { notices, wallets } = deps;
  /*- An action's request runs. */
  let busy = false;
  /*- Counts the wallet's changes. */
  let epoch = 0;
  let followed: Followed | null = null;
  /*- The transactions the wallet's window is open for. */
  const prompting = new Set<string>();
  /*- Signed bytes the server does not have yet, by transaction. */
  const kept = new Map<string, string>();
  /*- The transactions whose signed bytes are being handed over. */
  const handing = new Set<string>();

  const draw = (): void => {
    const id = followed?.view.id ?? "";
    deps.draw(followed?.view ?? null, {
      prompting: prompting.has(id),
      kept: kept.has(id),
      own: followed?.own ?? false,
      trouble:
        followed?.silent === true ? SILENT : (followed?.unsigned ?? null),
    });
  };

  const held = (): string | null => {
    if (busy) {
      return PREPARING;
    }
    return followed?.view.state === "sending" ? ON_ITS_WAY : null;
  };

  /*- Logs a new state of the transaction: with a warning when the
      network did not take it. */
  const logState = (view: TxView): void => {
    const why = view.problem === null ? "" : `: ${view.problem}`;
    const write =
      view.state === "failed" || view.state === "expired"
        ? pageLog.warn
        : pageLog.info;
    write(txLine(view, view.state, why));
  };

  const say = (view: TxView): void => {
    if (view.state === "landed") {
      notices.show("good", `Your ${view.summary.kind} landed.`, "tx");
    } else if (view.state === "failed") {
      notices.show("error", inOne(view.status, view.problem ?? ""), "tx");
    } else if (view.state === "expired") {
      notices.show("warning", view.status, "tx");
    }
  };

  /*- Takes news of the transaction the page follows: nothing of
      another transaction, and nothing older than what is shown. */
  const apply = (view: TxView): void => {
    const before = followed;
    if (
      before === null ||
      before.view.id !== view.id ||
      view.version <= before.view.version
    ) {
      return;
    }
    const isWaiting = view.state === "awaiting-signature";
    const unsigned = isWaiting ? before.unsigned : null;
    followed = { ...before, view, silent: false, unsigned };
    if (!isWaiting) {
      kept.delete(view.id);
    }
    draw();
    if (before.view.state !== view.state) {
      logState(view);
      deps.heldChanged();
      if (isSettled(view)) {
        say(view);
        deps.settled(view, before.own);
      }
    }
  };

  const unfollow = (): void => {
    followed?.watch.abort();
    followed = null;
    draw();
    deps.heldChanged();
  };

  /*- The app forgot the transaction, as when it was started again. */
  const forgotten = (view: TxView): void => {
    const wasSigned = kept.delete(view.id);
    pageLog.warn(txLine(view, "the app no longer knows it"));
    unfollow();
    notices.clear("sign");
    if (wasSigned) {
      notices.show("warning", FORGOTTEN_SIGNED, "tx");
    } else {
      notices.show("status", FORGOTTEN, "tx");
    }
  };

  /*- Marks whether the app answers the wait for a transaction's news:
      `why` is `null` when it does, and else says why it does not. */
  const setSilent = (id: string, why: string | null): void => {
    const silent = why !== null;
    if (followed?.view.id !== id || followed.silent === silent) {
      return;
    }
    followed = { ...followed, silent };
    if (silent) {
      pageLog.warn(txLine(followed.view, "no news of it", `: ${why}`));
    } else {
      pageLog.info(txLine(followed.view, "the app gives news of it again"));
    }
    draw();
  };

  /*- Takes a failed wait. Says whether the wait is over: it is when
      the page ended it, or the app no longer knows the transaction. */
  const waitFailed = (id: string, error: unknown): boolean => {
    if (isAbort(error)) {
      return true;
    }
    if (error instanceof ApiError && error.status === 404) {
      if (followed?.view.id === id) {
        forgotten(followed.view);
      }
      return true;
    }
    setSilent(id, reasonOf(error));
    return false;
  };

  /*- Waits for news of one transaction, for as long as the page
      follows it and something can still change. */
  const watch = async (id: string, signal: AbortSignal): Promise<void> => {
    while (!signal.aborted) {
      const now = followed;
      if (now === null || now.view.id !== id || now.view.done) {
        return;
      }
      const after = now.view.version;
      try {
        const path = `${txPath(API_PATHS.transaction, id)}?after=${after}`;
        const view = await getJson<TxView>(path, signal);
        setSilent(id, null);
        apply(view);
        await pause(view.version > after ? 0 : NO_NEWS_MS, signal);
      } catch (error) {
        if (signal.aborted || waitFailed(id, error)) {
          return;
        }
        await pause(RETRY_MS, signal);
      }
    }
  };

  const follow = (view: TxView, own: boolean): void => {
    followed?.watch.abort();
    const controller = new AbortController();
    const watched = { watch: controller, silent: false, unsigned: null };
    followed = { view, own, ...watched };
    pageLog.info(
      txLine(view, own ? "prepared" : "learned of", `, state= ${view.state}`),
    );
    draw();
    deps.heldChanged();
    void watch(view.id, controller.signal);
  };

  const decline = async (id: string): Promise<void> => {
    kept.delete(id);
    try {
      apply(await postJson<TxView>(txPath(API_PATHS.declined, id), {}));
    } catch (error) {
      /*- Nothing was signed, so nothing can be sent. A transaction the
          app could not be told of stays unsigned until the next one
          takes its place. */
      logFailed(
        `[tx] the app was not told that transaction ${id} was declined`,
        error,
      );
      draw();
    }
  };

  /*- Hands signed bytes to the server. They are kept until it has
      them, or refuses them. */
  const hand = async (id: string, bytes: string): Promise<void> => {
    if (handing.has(id)) {
      return;
    }
    handing.add(id);
    try {
      const body: SignedBody = {
        transaction: bytes,
        ...deps.settings.orderAlong(),
      };
      const view = await postJson<TxView>(txPath(API_PATHS.signed, id), body);
      kept.delete(id);
      notices.clear("sign");
      apply(view);
    } catch (error) {
      if (error instanceof ApiError && error.status !== 0) {
        logFailed(`[tx] the app refused the signed transaction ${id}`, error);
        if (error.status === 404 && followed?.view.id === id) {
          forgotten(followed.view);
        } else {
          kept.delete(id);
          notices.show("warning", error.message, "sign");
        }
      } else {
        logFailed(
          `[tx] the signed transaction ${id} is kept on this page, as the ` +
            "app could not be given it",
          error,
        );
        notices.show("warning", NOT_HANDED, "sign");
      }
    } finally {
      handing.delete(id);
      draw();
    }
  };

  /*- What the wallet answered when it did not sign. */
  const notSigned = async (view: TxView, error: unknown): Promise<void> => {
    const { id } = view;
    const why = `: ${reasonOf(error)}`;
    prompting.delete(id);
    if (isRejection(error)) {
      pageLog.info(txLine(view, "turned down in the wallet", why));
      notices.show("status", DECLINED, "sign");
      await decline(id);
      return;
    }
    pageLog.warn(txLine(view, "the wallet did not sign", why));
    const words = inOne(
      `Your wallet did not sign: ${messageOf(error)}`,
      "Nothing was sent.",
    );
    if (followed?.view.id === id) {
      const next = "Press Sign in Your Wallet to try again, or cancel it.";
      followed = { ...followed, unsigned: inOne(words, next) };
    } else {
      notices.show("warning", words, "sign");
    }
    draw();
  };

  /*- What the wallet signed: kept, and handed to the server. */
  const wasSigned = async (view: TxView, signed: Uint8Array): Promise<void> => {
    const { id } = view;
    prompting.delete(id);
    const bytes = base64Of(signed);
    kept.set(id, bytes);
    pageLog.info(txLine(view, "signed in the wallet"));
    if (view.wallet !== wallets.address()) {
      notices.show(
        "status",
        `The transaction you approved is for the wallet ` +
          `${elide(view.wallet)}, which this tab no longer shows. It is ` +
          "being sent all the same; connect that wallet to follow it.",
        "sign",
      );
    }
    await hand(id, bytes);
  };

  /*- Asks the wallet to sign a transaction: once only. */
  const ask = async (view: TxView): Promise<void> => {
    const { id } = view;
    const waiting = kept.get(id);
    if (waiting !== undefined) {
      await hand(id, waiting);
      return;
    }
    if (view.unsigned === null || prompting.has(id)) {
      return;
    }
    prompting.add(id);
    if (followed?.view.id === id) {
      followed = { ...followed, unsigned: null };
    }
    pageLog.info(txLine(view, "the wallet is asked to sign"));
    draw();
    let signed: Uint8Array;
    try {
      signed = await wallets.sign(view.wallet, bytesOfBase64(view.unsigned));
    } catch (error) {
      await notSigned(view, error);
      return;
    }
    await wasSigned(view, signed);
  };

  return {
    held,
    prepare: async (path, body) => {
      if (busy) {
        return;
      }
      if (body.wallet !== wallets.address()) {
        pageLog.info(
          `[tx] none is asked for, at ${path}: the wallet changed while ` +
            "the person was asked to confirm",
        );
        notices.show("status", WALLET_CHANGED_BEFORE, "prepare");
        return;
      }
      busy = true;
      deps.preparing(true);
      deps.heldChanged();
      const mine = epoch;
      pageLog.info(`[tx] the app is asked to prepare one, at ${path}`);
      let view: TxView;
      try {
        view = await postJson<TxView>(path, {
          ...body,
          ...deps.settings.orderAlong(),
        });
      } catch (error) {
        busy = false;
        logFailed(`[tx] the app prepared none, at ${path}`, error);
        deps.preparing(false);
        deps.heldChanged();
        const status = error instanceof ApiError ? error.status : FAILED;
        notices.show(
          status < FAILED ? "warning" : "error",
          messageOf(error),
          "prepare",
        );
        /*- The notice is at the top of the page. The card is where the
            person looks for the transaction. */
        deps.refused(messageOf(error));
        deps.focus();
        if (status >= REFUSED && status < FAILED) {
          /*- What the page shows may be behind the network. */
          deps.refresh();
        }
        return;
      }
      busy = false;
      deps.preparing(false);
      if (mine !== epoch) {
        pageLog.info(
          txLine(view, "dropped unsigned, as the wallet changed meanwhile"),
        );
        deps.heldChanged();
        notices.show("status", WALLET_CHANGED, "prepare");
        await decline(view.id);
        return;
      }
      notices.clear("prepare");
      notices.clear("sign");
      notices.clear("tx");
      /*- Taking the transaction up and asking for the overview again
          are one step: an overview asked before is dropped by it. */
      follow(view, true);
      deps.refresh();
      deps.focus();
      await ask(view);
    },
    learn: (view) => {
      if (view === null) {
        if (followed !== null && !followed.view.done) {
          forgotten(followed.view);
        }
        return;
      }
      if (followed?.view.id === view.id) {
        apply(view);
      } else if (view.wallet === wallets.address()) {
        follow(view, false);
      }
    },
    walletChanged: () => {
      epoch += 1;
      unfollow();
    },
    sign: () => {
      if (followed !== null) {
        void ask(followed.view);
      }
    },
    cancel: () => {
      if (followed?.view.state === "awaiting-signature") {
        pageLog.info(txLine(followed.view, "canceled on the page"));
        void decline(followed.view.id);
      }
    },
  };
}
