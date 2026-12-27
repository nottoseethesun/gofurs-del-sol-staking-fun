/**
 * The three things a staker does: stake, claim a stake's rewards, and
 * unstake. Each is put to the person to confirm, in plain facts, and
 * then handed to the page's transaction flow (`tx-flow.ts`).
 *
 * The facts come from the page's latest read of the pool and the
 * wallet, and from the server's preview of a stake. Nothing here works
 * out an amount. The server plans the transaction again from the
 * network as it stands when the person continues (`lib/staking/plan.ts`),
 * and the wallet shows what it will sign.
 *
 * @module
 */
import {
  API_PATHS,
  type StakeActionBody,
  type StakeBody,
} from "../../../lib/staking/api-paths.ts";
import type {
  PoolView,
  StakeView,
  WalletView,
} from "../../../lib/staking/view-types.ts";
import type { ClientInfo } from "./client-info.ts";
import type { Confirm, ConfirmFact } from "./confirm.ts";
import { MISSING, daysText, weightText } from "./format.ts";
import type { StakeRequest } from "./stake-form.ts";
import { claimablePieces, hasRewards } from "./stake-row.ts";
import type { PreparePath } from "./tx-flow.ts";

/** What the staking tokens are, and what to do with them. */
const STAKING_TOKENS: ReadonlyArray<string> = [
  "Keep these: They are the Liquid Staking Token for $gofurs, " +
    "and you need them to unstake.",
  "They are not a Staking Reward.",
];

/** The page's latest read of the pool and the connected wallet. */
export interface ActionRead {
  /** The pool. */
  readonly pool: PoolView;
  /** The wallet. */
  readonly wallet: WalletView;
}

/** What the actions use from the rest of the page. */
export interface ActionsDeps {
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Asks the person to confirm. */
  readonly confirm: Confirm;
  /** The latest read; `null` when no wallet is connected or none is read. */
  readonly read: () => ActionRead | null;
  /** Whether rewards in wrapped SOL are to arrive as SOL. */
  readonly unwrap: () => boolean;
  /** Prepares a transaction. */
  readonly prepare: (
    path: PreparePath,
    body: StakeBody | StakeActionBody,
  ) => Promise<void>;
}

/** The three actions. */
export interface Actions {
  /** Stakes what the form asked for. */
  readonly stake: (request: StakeRequest) => void;
  /** Claims a stake's rewards. */
  readonly claim: (stake: StakeView) => void;
  /** Unstakes a stake. */
  readonly unstake: (stake: StakeView) => void;
}

/** What a new stake's confirmation warns of. */
const LOCKED =
  "A stake cannot be taken out before its lock-up ends, for any reason, " +
  "unless the pool's authority allows early withdrawals. The app cannot " +
  "undo it.";

/** What an early unstake's confirmation warns of. */
const EARLY =
  "This stake's lock-up has not ended. The pool's authority allows early " +
  "withdrawals now, so the network will take this unstake.";

/** What every unstake ends. */
const ENDS = "Unstaking ends this stake: it earns no further rewards.";

/**
 * Builds the three actions.
 *
 * @param deps - What they use from the rest of the page.
 * @returns The actions.
 */
export function createActions(deps: ActionsDeps): Actions {
  /*- Whether a reward of this stake arrives as SOL. */
  const unwrapNote = (pool: PoolView, stake: StakeView): ConfirmFact | null => {
    const wrapped = pool.rewards.some(
      (reward, index) =>
        reward.token.mint === deps.info.wrappedSolMint &&
        BigInt(stake.claimable[index] ?? "0") > 0n,
    );
    return wrapped && deps.unwrap()
      ? {
          label: "Wrapped SOL",
          value: ["arrives as SOL: the wallet's wrapped SOL account is closed"],
        }
      : null;
  };

  const act = async (
    kind: "claim" | "unstake",
    stake: StakeView,
  ): Promise<void> => {
    const read = deps.read();
    if (read === null) {
      return;
    }
    const { pool, wallet } = read;
    const number = stake.nonce + 1;
    const rewards: ConfirmFact = {
      label: kind === "claim" ? "You Claim" : "Rewards Paid With It",
      value: hasRewards(stake)
        ? claimablePieces(stake.claimable, pool)
        : ["Nothing"],
    };
    const facts: Array<ConfirmFact> =
      kind === "claim"
        ? [rewards]
        : [
            {
              label: "You Receive Back",
              value: [{ amount: stake.amount, token: pool.token }],
            },
            rewards,
            {
              label: "You Return",
              value: pool.flags.withdrawIgnoresStakeTokens
                ? ["Nothing"]
                : [{ amount: stake.stakeTokens, token: pool.stakeToken }],
            },
          ];
    const note = unwrapNote(pool, stake);
    const early = kind === "unstake" && !stake.unlocked;
    const go = await deps.confirm({
      title:
        kind === "claim"
          ? `Claim the Rewards of Stake ${number}`
          : `Unstake Stake ${number}`,
      facts: note === null ? facts : [...facts, note],
      warning: kind === "claim" ? null : early ? `${EARLY} ${ENDS}` : ENDS,
    });
    if (go) {
      await deps.prepare(
        kind === "claim" ? API_PATHS.claim : API_PATHS.unstake,
        { wallet: wallet.address, nonce: stake.nonce, unwrap: deps.unwrap() },
      );
    }
  };

  const stake = async (request: StakeRequest): Promise<void> => {
    const read = deps.read();
    if (read === null || read.wallet.freeNonce === null) {
      return;
    }
    const { pool, wallet } = read;
    const { preview } = request;
    const nonce = read.wallet.freeNonce;
    const go = await deps.confirm({
      title: "Confirm Your Stake",
      facts: [
        {
          label: "You Stake",
          value: [{ amount: request.amount, token: pool.token }],
        },
        { label: "Lock-up", value: [daysText(request.lockupSeconds)] },
        {
          label: "Unlocks About",
          value: [preview === null ? MISSING : { ahead: preview.unlocksAt }],
        },
        {
          label: "Weight",
          value: [preview === null ? MISSING : weightText(preview.weight)],
        },
        {
          label: "Staking Tokens",
          value: [
            preview === null
              ? MISSING
              : { amount: preview.stakeTokens, token: pool.stakeToken },
          ],
          notes: STAKING_TOKENS,
        },
        { label: "It Becomes", value: [`stake ${nonce + 1} of this wallet`] },
      ],
      warning: LOCKED,
    });
    if (go) {
      await deps.prepare(API_PATHS.stake, {
        wallet: wallet.address,
        amount: request.amount.toString(),
        lockupSeconds: request.lockupSeconds,
        nonce,
      });
    }
  };

  return {
    stake: (request) => {
      void stake(request);
    },
    claim: (which) => {
      void act("claim", which);
    },
    unstake: (which) => {
      void act("unstake", which);
    },
  };
}
