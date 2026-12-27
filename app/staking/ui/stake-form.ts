/**
 * The card "Stake Gofurs del Sol": an amount, a lock-up, and a live picture of
 * what that stake would be.
 *
 * As the person types, or moves the lock-up slider, the form asks the
 * server what the stake would be (`API_PATHS.preview`): its weight,
 * its shares, the staking tokens it mints, when it unlocks, and its
 * Sea Creature sizes, the stake's own and the whole wallet's with it.
 * It asks for any amount, also one the wallet does not hold.
 * The page works none of that out itself. The form waits a moment
 * after the last change before it asks, and only the answer to its
 * latest question is drawn (`lib/ui/latest.ts`). A question that failed
 * is asked again with the page's next read of the pool.
 *
 * A field's mistake is said under the field once the person has left
 * it, or has pressed Stake, and not while they are still typing their
 * first try. It goes away as soon as the field is right. A screen
 * reader hears it through the page's announcer, and finds the field
 * marked invalid and described by the mistake. Pressing Stake with a
 * mistake in the form moves the focus to the first field that has one.
 *
 * Pressing Stake with everything in order hands the stake to the rest
 * of the page, which asks the person to confirm it (`tx-flow.ts`).
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import { API_PATHS, type PreviewBody } from "../../../lib/staking/api-paths.ts";
import type {
  PoolView,
  PreviewView,
  WalletView,
} from "../../../lib/staking/view-types.ts";
import { ApiError, postJson } from "../../../lib/ui/api.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { cloneTemplate } from "../../../lib/ui/template.ts";
import type { ClientInfo } from "./client-info.ts";
import {
  DAY_SECONDS,
  DOT,
  countText,
  shareText,
  sizeText,
  weightText,
} from "./format.ts";
import type { LocalSettings } from "./local-settings.ts";
import type { TokenMarks } from "./marks.ts";
import { sizeMark } from "./size-mark.ts";
import {
  amountAsTyped,
  daysRange,
  presetDays,
  presetLabel,
  previewAsked,
  readAmount,
  readDays,
  type DaysRange,
  type Read,
} from "./stake-input.ts";
import { timeMarks } from "./time-mark.ts";
import { UNREAD_WORDS, type WalletUnread } from "./wallet-unread.ts";

/** A stake the person asked for. */
export interface StakeRequest {
  /** The tokens to stake, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: number;
  /** What the server said the stake would be; `null` when not read. */
  readonly preview: PreviewView | null;
}

/** What the form uses from the rest of the page. */
export interface StakeFormDeps {
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** What the person set: a preview brings the rpc order along. */
  readonly settings: Pick<LocalSettings, "orderAlong">;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** Says something once to a screen reader. */
  readonly announce: (message: string) => void;
  /** Why no action can be taken now; `null` when one can. */
  readonly held: () => string | null;
  /** Opens the list of wallets to connect. */
  readonly connect: () => void;
  /** Takes a stake the person asked for. */
  readonly submit: (request: StakeRequest) => void;
  /** Told the lock-up the form shows, in days; `null` for none. */
  readonly lockupShown: (days: number | null) => void;
}

/** The card "Stake Gofurs del Sol". */
export interface StakeForm {
  /**
   * Takes a read of the pool and the wallet.
   *
   * @param pool - The pool; `null` while it is not read.
   * @param wallet - The connected wallet; `null` when there are no
   *   figures of one.
   * @param why - Why there are none, for a wallet that is `null`.
   */
  readonly draw: (
    pool: PoolView | null,
    wallet: WalletView | null,
    why: WalletUnread,
  ) => void;
  /** Draws the button again, as what holds an action changes. */
  readonly redraw: () => void;
  /** Empties the amount, as after a stake that landed. */
  readonly clear: () => void;
}

/** One of the form's two fields. */
interface Field {
  readonly input: HTMLInputElement;
  readonly error: HTMLParagraphElement;
  /** The field's name, as its label says it. */
  readonly label: string;
  /** Whether the person has left the field, or pressed Stake. */
  touched: boolean;
  /** The mistake shown under it; empty for none. */
  shown: string;
}

/** What the preview says before there is an amount. */
const PREVIEW_IDLE =
  "Enter an amount to see its weight, its shares and its Sea Creature size.";

/** What the preview says when the server could not be asked. */
const PREVIEW_FAILED =
  "The preview could not be worked out just now. The app tries again by " +
  "itself. Staking is not affected.";

/**
 * Shows or clears a field's mistake, and keeps what a screen reader is
 * told in step with it.
 *
 * @param field - The field.
 * @param problem - The mistake; empty for none.
 */
function showProblem(field: Field, problem: string): void {
  const invalid = problem !== "";
  field.shown = problem;
  field.error.textContent = problem;
  setVisible(field.error, invalid);
  field.input.setAttribute("aria-invalid", String(invalid));
  const described = (field.input.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id !== "" && id !== field.error.id);
  if (invalid) {
    described.push(field.error.id);
  }
  field.input.setAttribute("aria-describedby", described.join(" "));
}

/**
 * Builds the card.
 *
 * @param deps - What it uses from the rest of the page.
 * @returns The card.
 */
export function createStakeForm(deps: StakeFormDeps): StakeForm {
  const { info, marks } = deps;
  const at = (id: string): HTMLElement => byId(`gofurs-${id}`, HTMLElement);
  const form = byId("gofurs-stake-form", HTMLFormElement);
  const slider = byId("gofurs-lockup-slider", HTMLInputElement);
  const max = byId("gofurs-amount-max", HTMLButtonElement);
  const submit = byId("gofurs-stake-submit", HTMLButtonElement);
  const connectInfo = byId("gofurs-stake-connect-info", HTMLButtonElement);
  const presets = at("lockup-presets");
  const previewStatus = at("preview-status");
  const previewFacts = at("preview-facts");
  const amount: Field = {
    input: byId("gofurs-amount", HTMLInputElement),
    error: byId("gofurs-amount-error", HTMLParagraphElement),
    label: "Amount to Stake",
    touched: false,
    shown: "",
  };
  const days: Field = {
    input: byId("gofurs-lockup-days", HTMLInputElement),
    error: byId("gofurs-lockup-error", HTMLParagraphElement),
    label: "Lock-up, in Days",
    touched: false,
    shown: "",
  };
  let pool: PoolView | null = null;
  let wallet: WalletView | null = null;
  /*- Why there are no figures of a wallet, while `wallet` is `null`. */
  let unread: WalletUnread = "none";
  /*- The lock-ups the slider and the presets were last set up for. */
  let range: DaysRange | null = null;
  /*- The preview last drawn, and what it was asked for. */
  let preview: { readonly asked: string; readonly view: PreviewView } | null =
    null;
  let waiting: number | null = null;
  /*- What the last question about the preview was, when it failed. */
  let failed: string | null = null;

  const balance = (): bigint | null =>
    wallet === null ? null : BigInt(wallet.tokens.amount);

  const readFields = (): {
    readonly amount: Read<bigint>;
    readonly days: Read<number>;
  } | null => {
    if (pool === null || range === null) {
      return null;
    }
    return {
      amount: readAmount(amount.input.value, pool.token, balance()),
      days: readDays(days.input.value, range),
    };
  };

  /*- Shows each touched field's mistake, and says a new one aloud. */
  const check = (say: Field | null): void => {
    const read = readFields();
    if (read === null) {
      return;
    }
    for (const [field, result] of [
      [amount, read.amount],
      [days, read.days],
    ] as const) {
      const problem = field.touched && !result.ok ? result.problem : "";
      const fresh = problem !== "" && problem !== field.shown;
      showProblem(field, problem);
      if (fresh && field === say) {
        deps.announce(`${field.label}: ${problem}`);
      }
    }
  };

  const drawPreview = (view: PreviewView): void => {
    if (pool === null) {
      return;
    }
    at("preview-weight").textContent = weightText(view.weight);
    /*- Every digit: the token's whole supply is a few thousand, so a
        stake's shares are often a small number. */
    at("preview-shares").textContent = formatAmount(
      BigInt(view.shares),
      pool.token.decimals,
    );
    marks.put(at("preview-stake-tokens"), {
      amount: view.stakeTokens,
      token: pool.stakeToken,
    });
    at("preview-unlocks").replaceChildren(...timeMarks(view.unlocksAt));
    at("preview-of-supply").replaceChildren(
      sizeMark(sizeText(view.stakeOfSupply)),
      DOT + shareText(view.stakeOfSupply, "of the circulating supply"),
    );
    at("preview-of-pool").replaceChildren(
      sizeMark(sizeText(view.stakeOfPool)),
      DOT +
        shareText(view.stakeOfPool, "of the pool's shares, with this stake"),
    );
    setVisible(at("preview-wallet-row"), view.walletOfPool !== null);
    at("preview-wallet").replaceChildren(
      sizeMark(sizeText(view.walletOfPool)),
      DOT + shareText(view.walletOfPool, "of the pool's shares"),
    );
    at("preview-wallet-now").replaceChildren(
      "now: ",
      sizeMark(sizeText(view.walletOfPoolNow)),
      DOT + shareText(view.walletOfPoolNow, "of the pool's shares"),
    );
    setVisible(previewFacts, true);
    previewFacts.classList.remove("gofurs-dimmed");
  };

  const previewer = latest<PreviewBody, PreviewView>({
    tag: "stake",
    what: "a preview of the stake",
    load: (body, signal) =>
      postJson<PreviewView>(
        API_PATHS.preview,
        { ...body, ...deps.settings.orderAlong() },
        signal,
      ),
    draw: (view, body) => {
      failed = null;
      preview = { asked: JSON.stringify(body), view };
      previewStatus.textContent = "";
      drawPreview(view);
    },
    fail: (error, body) => {
      failed = JSON.stringify(body);
      preview = null;
      setVisible(previewFacts, false);
      previewStatus.textContent =
        error instanceof ApiError && error.status !== 0
          ? error.message
          : PREVIEW_FAILED;
    },
  });

  /*- What the server is asked for the form as it stands; `null` when
      a field cannot be read. */
  const bodyOf = (): PreviewBody | null =>
    pool === null || range === null
      ? null
      : previewAsked(
          { amount: amount.input.value, days: days.input.value },
          { token: pool.token, range },
          wallet?.address ?? null,
        );

  const askPreview = (): void => {
    if (waiting !== null) {
      window.clearTimeout(waiting);
      waiting = null;
    }
    /*- An answer still on its way is to what the form held before. */
    previewer.cancel();
    const before = failed;
    failed = null;
    const body = bodyOf();
    if (body === null) {
      preview = null;
      setVisible(previewFacts, false);
      previewStatus.textContent = PREVIEW_IDLE;
      return;
    }
    /*- What was wrong was said of what the form held then. */
    if (before !== null && before !== JSON.stringify(body)) {
      previewStatus.textContent = "";
    }
    /*- Seen only when the answer takes long (`styles.css`). */
    previewFacts.classList.add("gofurs-dimmed");
    waiting = window.setTimeout(() => {
      waiting = null;
      void previewer.ask(body);
    }, info.previewDelayMs);
  };

  const drawButton = (): void => {
    const held = deps.held();
    const closed = pool?.flags.depositsDisabled === true;
    const full = wallet !== null && wallet.freeNonce === null;
    /*- What stands in for a wallet that has no figures. */
    const words = wallet === null ? UNREAD_WORDS[unread] : null;
    const isWaiting = wallet === null && unread !== "none";
    submit.disabled = closed || full;
    /*- Connecting a wallet from this button gives the focus back to it,
        and so does the question that a stake is confirmed in. So the
        button is not `disabled` while that wallet is read, or while a
        transaction is prepared, which would drop the focus: it says that
        it is off, and does nothing. */
    submit.setAttribute("aria-disabled", String(isWaiting || held !== null));
    submit.textContent = words?.button ?? "Stake";
    setVisible(connectInfo, wallet === null && unread === "none");
    at("stake-hint").textContent =
      held ??
      (closed
        ? "The pool takes no new stakes now: its authority has switched " +
          "deposits off."
        : full
          ? "This wallet has used every stake number the app looks up. " +
            "Unstake one first."
          : (words?.stake ?? ""));
  };

  const setDays = (value: number): void => {
    days.input.value = String(value);
    slider.value = String(value);
    deps.lockupShown(value);
    check(null);
    askPreview();
  };

  const setUpRange = (next: DaysRange, view: PoolView): void => {
    range = next;
    slider.min = String(next.min);
    slider.max = String(next.max);
    at("lockup-hint").textContent =
      `From ${countText(next.min)} to ${countText(next.max)} days. A longer ` +
      `lock-up weighs more: ${weightText(view.baseWeight)} at ` +
      `${countText(next.min)} days, up to ${weightText(view.maxWeight)} at ` +
      `${countText(next.max)} days.`;
    presets.replaceChildren(
      ...presetDays(info.lockupPresetDays, next).map((value) => {
        const button = cloneTemplate(
          "gofurs-preset-template",
          HTMLButtonElement,
        );
        button.textContent = presetLabel(value);
        button.addEventListener("click", () => {
          days.touched = true;
          setDays(value);
        });
        return button;
      }),
    );
    if (days.input.value.trim() === "") {
      setDays(next.min);
    }
  };

  const drawHints = (): void => {
    const hint = at("amount-hint");
    if (pool === null || wallet === null) {
      hint.textContent = UNREAD_WORDS[unread].amount;
    } else {
      marks.put(
        hint,
        "This wallet holds ",
        { amount: wallet.tokens.amount, token: pool.token },
        " to stake.",
      );
    }
    at("amount-unit").textContent = pool?.token.symbol ?? "";
    max.disabled = wallet === null || BigInt(wallet.tokens.amount) === 0n;
  };

  for (const field of [amount, days]) {
    field.input.addEventListener("blur", () => {
      if (field.input.value.trim() !== "") {
        field.touched = true;
      }
      check(field);
    });
  }
  amount.input.addEventListener("input", () => {
    check(null);
    askPreview();
  });
  days.input.addEventListener("input", () => {
    const read = range === null ? null : readDays(days.input.value, range);
    if (read?.ok === true) {
      slider.value = String(read.value);
      deps.lockupShown(read.value);
    }
    check(null);
    askPreview();
  });
  slider.addEventListener("input", () => {
    days.touched = true;
    setDays(Number(slider.value));
  });
  max.addEventListener("click", () => {
    if (pool !== null && wallet !== null) {
      amount.touched = true;
      amount.input.value = amountAsTyped(
        BigInt(wallet.tokens.amount),
        pool.token.decimals,
      );
      check(null);
      askPreview();
    }
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (wallet === null) {
      if (unread === "none") {
        deps.connect();
      }
      return;
    }
    if (deps.held() !== null) {
      return;
    }
    amount.touched = true;
    days.touched = true;
    check(null);
    const read = readFields();
    if (read === null || !read.amount.ok || !read.days.ok) {
      /*- The focus reaching the field makes a screen reader say its
          mistake. */
      (read?.amount.ok === false ? amount : days).input.focus();
      return;
    }
    const body = bodyOf();
    deps.submit({
      amount: read.amount.value,
      lockupSeconds: read.days.value * DAY_SECONDS,
      preview:
        preview !== null && preview.asked === JSON.stringify(body)
          ? preview.view
          : null,
    });
  });
  previewStatus.textContent = PREVIEW_IDLE;

  return {
    draw: (nextPool, nextWallet, why) => {
      const walletChanged = nextWallet?.address !== wallet?.address;
      pool = nextPool;
      wallet = nextWallet;
      unread = why;
      if (nextPool !== null) {
        const { minLockupSeconds, maxLockupSeconds } = nextPool;
        const next = daysRange(minLockupSeconds, maxLockupSeconds);
        if (range?.min !== next.min || range.max !== next.max) {
          setUpRange(next, nextPool);
        }
      }
      drawHints();
      drawButton();
      check(null);
      if (walletChanged || failed !== null) {
        askPreview();
      }
    },
    redraw: drawButton,
    clear: () => {
      amount.input.value = "";
      amount.touched = false;
      check(null);
      askPreview();
    },
  };
}
