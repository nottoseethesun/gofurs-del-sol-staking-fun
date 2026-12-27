/**
 * The card "Your Transaction": the one transaction the page follows,
 * from the moment it is prepared until the network has settled it.
 *
 * The card says what the transaction does, shows how far it has got
 * as five steps (prepared, signed, sent, confirmed, final), and says
 * where it stands in a sentence the server wrote. When something
 * slows it or stops it, a second sentence says what, and what to do.
 *
 * Everything shown comes from the server's record of the transaction
 * (`lib/chain/tx-tracker.ts`). The page adds only what it alone
 * knows: whether the wallet's window is open for it, and whether its
 * signed bytes still wait to be handed over.
 *
 * @module
 */
import type { TxState, TxView } from "../../../lib/chain/tx-tracker.ts";
import type { PlannedAmount } from "../../../lib/staking/plan.ts";
import { byId, liveLine, onPress, setVisible } from "../../../lib/ui/dom.ts";
import type { ClientInfo } from "./client-info.ts";
import { MISSING, bothTimes, daysText, solText } from "./format.ts";
import { showTransaction } from "./links.ts";
import type { Piece, TokenMarks } from "./marks.ts";

/** A step's state, as the stylesheet knows it. */
type StepState = "done" | "current" | "stopped" | "todo";

/** The five steps, in order. */
const STEPS = ["prepared", "signed", "sent", "confirmed", "final"] as const;

/** What the page alone knows of the transaction it follows. */
export interface TxLocal {
  /** Whether the wallet's window is open for it. */
  readonly prompting: boolean;
  /** Whether its signed bytes still wait to be handed to the app. */
  readonly kept: boolean;
  /** Whether this page prepared it. */
  readonly own: boolean;
  /** Whether the app has stopped answering the page's wait for news. */
  readonly silent: boolean;
}

/** What the card's two buttons do. */
export interface TxPanelActions {
  /** Asks the wallet to sign, or hands over the kept signed bytes. */
  readonly sign: () => void;
  /** Cancels the transaction before it is signed. */
  readonly cancel: () => void;
}

/** The card "Your Transaction". */
export interface TxPanel {
  /** Draws the transaction; `null` for none. */
  readonly draw: (view: TxView | null, local: TxLocal) => void;
  /** Says, or stops saying, that a transaction is being prepared. */
  readonly preparing: (on: boolean) => void;
  /**
   * Says why none was prepared, until the next one is asked for or the
   * card has another transaction to show.
   */
  readonly refused: (why: string) => void;
  /** Moves the focus to the card, as a transaction is prepared. */
  readonly focus: () => void;
}

/** What the card says when the app stops answering its wait. */
const SILENT =
  "The app's server is not answering, so this may be out of date. The " +
  "app keeps asking it. A transaction that was sent is settled by the " +
  "network either way.";

/** What the card says of a transaction another page prepared. */
const NOT_OWN =
  "This transaction was prepared in another tab, or before this tab " +
  "was reloaded. Sign it here with the button below, or cancel it.";

/**
 * How far a transaction has got: the state of each of the five steps.
 *
 * @param view - The transaction.
 * @returns Each step's state, in the steps' order.
 */
export function stepStates(
  view: Pick<TxView, "state" | "sent" | "finalized" | "done">,
): ReadonlyArray<StepState> {
  /*- How many steps are done, and what the next one is. */
  const reached = (done: number, next: StepState): ReadonlyArray<StepState> =>
    STEPS.map((_step, index) =>
      index < done ? "done" : index === done ? next : "todo",
    );
  const states: Readonly<Record<TxState, ReadonlyArray<StepState>>> = {
    "awaiting-signature": reached(1, "current"),
    sending: reached(view.sent ? 3 : 2, "current"),
    /*- A landed one that is watched no longer waits for nothing. */
    landed: view.finalized
      ? reached(5, "todo")
      : reached(4, view.done ? "todo" : "current"),
    failed: reached(view.sent ? 3 : 2, "stopped"),
    expired: reached(view.sent ? 3 : 2, "stopped"),
    declined: reached(1, "stopped"),
    replaced: reached(1, "stopped"),
  };
  return states[view.state];
}

/**
 * A list of amounts, as a line's pieces.
 *
 * @param amounts - The amounts.
 * @returns The pieces, joined by `and`.
 */
function listed(amounts: ReadonlyArray<PlannedAmount>): Array<Piece> {
  const pieces: Array<Piece> = [];
  for (const amount of amounts) {
    if (pieces.length > 0) {
      pieces.push(" and ");
    }
    pieces.push({ amount: amount.amount, token: amount });
  }
  return pieces;
}

/**
 * What a transaction does, as a line's pieces.
 *
 * @param view - The transaction.
 * @returns Such as `Stake $gofurs 1,000 for 365 days, as stake 3.`
 */
export function whatItDoes(view: TxView): ReadonlyArray<Piece> {
  const { summary } = view;
  const number = summary.nonce + 1;
  const rewards = summary.rewards.filter(
    (reward) => BigInt(reward.amount) > 0n,
  );
  const unwraps = summary.unwraps ? " Wrapped SOL arrives as SOL." : "";
  if (summary.kind === "stake") {
    return [
      "Stake ",
      ...listed(summary.tokens === null ? [] : [summary.tokens]),
      summary.lockupSeconds === null
        ? ""
        : ` for ${daysText(summary.lockupSeconds)}`,
      `, as stake ${number}.`,
    ];
  }
  if (summary.kind === "claim") {
    return rewards.length === 0
      ? [`Claim the rewards of stake ${number}.${unwraps}`]
      : [
          `Claim the rewards of stake ${number}: `,
          ...listed(rewards),
          `.${unwraps}`,
        ];
  }
  return [
    `Unstake stake ${number}: `,
    ...listed(summary.tokens === null ? [] : [summary.tokens]),
    " back",
    ...(rewards.length === 0 ? [] : [", with ", ...listed(rewards)]),
    `.${unwraps}`,
  ];
}

/**
 * Builds the card.
 *
 * @param info - What the server told the page when it opened.
 * @param marks - Writes amounts of tokens.
 * @param actions - What the card's buttons do.
 * @returns The card.
 */
export function createTxPanel(
  info: ClientInfo,
  marks: TokenMarks,
  actions: TxPanelActions,
): TxPanel {
  const at = (id: string): HTMLElement => byId(`gofurs-tx-${id}`, HTMLElement);
  const title = at("title");
  const empty = at("empty");
  const preparingLine = at("preparing");
  const refusedLine = at("refused");
  const full = at("full");
  /*- Whether a transaction is drawn, and whether one is being
      prepared: together they say which of the card's lines stands. */
  let drawn = false;
  let preparing = false;
  /*- Why the last one that was asked for was not prepared. */
  let refusal: string | null = null;

  const drawLines = (): void => {
    setVisible(preparingLine, preparing);
    setVisible(refusedLine, refusal !== null);
    refusedLine.textContent = refusal ?? "";
    setVisible(empty, !drawn && !preparing && refusal === null);
  };
  const steps = [...at("steps").querySelectorAll("li")];
  const problem = at("problem");
  const sayStatus = liveLine(at("status"));
  const sayProblem = liveLine(problem);
  const signature = byId("gofurs-tx-signature", HTMLAnchorElement);
  const sign = byId("gofurs-tx-sign", HTMLButtonElement);
  const cancel = byId("gofurs-tx-cancel", HTMLButtonElement);

  const signPress = onPress(sign, actions.sign);
  cancel.addEventListener("click", actions.cancel);

  const drawSteps = (view: TxView): void => {
    const states = stepStates(view);
    steps.forEach((step, index) => {
      const state = states[index] ?? "todo";
      step.setAttribute("data-state", state);
      if (state === "current") {
        step.setAttribute("aria-current", "step");
      } else {
        step.removeAttribute("aria-current");
      }
    });
  };

  const drawButtons = (view: TxView, local: TxLocal): void => {
    const waiting = view.state === "awaiting-signature";
    const canCancel = waiting && !local.kept;
    const had = document.activeElement;
    setVisible(sign, waiting);
    setVisible(cancel, canCancel);
    /*- A button that goes away would drop the focus. */
    if ((had === sign && !waiting) || (had === cancel && !canCancel)) {
      title.focus({ preventScroll: true });
    }
    signPress.setOff(local.prompting);
    sign.textContent = local.kept
      ? "Hand the Signed Transaction to the App Again"
      : local.prompting
        ? "Waiting for Your Wallet…"
        : "Sign in Your Wallet";
  };

  return {
    draw: (view, local) => {
      drawn = view !== null;
      refusal = null;
      drawLines();
      setVisible(full, view !== null);
      if (view === null) {
        return;
      }
      marks.put(at("what"), ...whatItDoes(view));
      drawSteps(view);
      const waiting = view.state === "awaiting-signature";
      sayStatus(
        waiting && !local.own && !local.prompting && !local.kept
          ? NOT_OWN
          : view.status,
      );
      const trouble = local.silent ? SILENT : view.problem;
      sayProblem(trouble ?? "");
      setVisible(problem, trouble !== null);
      if (view.signature === null) {
        signature.removeAttribute("href");
        signature.removeAttribute("title");
        signature.textContent = MISSING;
      } else {
        showTransaction(signature, info, view.signature);
      }
      at("fee").textContent = solText(view.feeLamports, 9);
      at("changed").textContent = bothTimes(view.changedAt, {
        seconds: true,
      });
      drawButtons(view, local);
    },
    preparing: (on) => {
      preparing = on;
      if (on) {
        refusal = null;
      }
      drawLines();
    },
    refused: (why) => {
      refusal = `No transaction was prepared. ${why}`;
      drawLines();
    },
    focus: () => {
      title.focus();
    },
  };
}
