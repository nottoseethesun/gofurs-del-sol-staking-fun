/**
 * The browser wallet: finding the wallets in this browser, connecting
 * one, and asking it to sign.
 *
 * The app holds no wallet of its own, and never takes a key. It uses
 * the wallets the person has installed as browser extensions. Those
 * announce themselves to a page by the Wallet Standard, and the
 * standard's own library lists them (`@wallet-standard/app`). The app
 * offers each one that can connect and can sign a Solana transaction
 * without sending it, which is how the common wallet detectors choose
 * too. It does not ask which networks a wallet lists: the app builds
 * each transaction for its own network and sends it there itself
 * (`lib/chain/follow.ts`), so the wallet only signs.
 *
 * Nothing is connected until the person picks a wallet, at every
 * visit. The wallet's own window asks them to approve the connection.
 * The app sees the account's address, and never a key.
 *
 * The wallet tells the page when the person switches account in it,
 * or disconnects there. The page follows: the address shown is always
 * the wallet's.
 *
 * Which wallets were found, and each connection, switch and failure, is
 * a line of the page's log, tagged `[wallet]`.
 *
 * @module
 */
import {
  SolanaSignTransaction,
  type SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
} from "@wallet-standard/features";
import { messageOf, reasonOf } from "../../../lib/error-message.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import type { ClientInfo } from "./client-info.ts";
import type { Copier } from "./copy.ts";
import { askDialog } from "./dialogs.ts";
import { elide } from "./format.ts";
import { showAddress } from "./links.ts";
import type { Notices } from "./notices.ts";

/** A wallet that can connect, and may be able to do more. */
type Features = Partial<
  StandardConnectFeature &
    StandardDisconnectFeature &
    StandardEventsFeature &
    SolanaSignTransactionFeature
>;

/** The wallet that is connected, and the account in use. */
interface Connected {
  readonly wallet: Wallet;
  readonly account: WalletAccount;
  /** Ends the page's listening to the wallet. */
  readonly forget: () => void;
}

/** What the wallets use from the rest of the page. */
export interface WalletsDeps {
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** The page's notices. */
  readonly notices: Notices;
  /** Copies a text to the clipboard. */
  readonly copy: Copier;
  /** Told whenever the connected address changes; `null` for none. */
  readonly changed: (address: string | null) => void;
}

/** The browser wallet. */
export interface Wallets {
  /** The connected account's address; `null` when none is connected. */
  readonly address: () => string | null;
  /** The connected wallet's name; `null` when none is connected. */
  readonly name: () => string | null;
  /** Opens the list of wallets to pick from. */
  readonly choose: () => void;
  /**
   * Asks the connected wallet to sign a transaction, without sending
   * it.
   *
   * @param address - The account the transaction was prepared for.
   * @param transaction - The unsigned transaction's bytes.
   * @returns The signed transaction's bytes.
   * @throws When that account is not the one connected, or the wallet
   *   does not sign.
   */
  readonly sign: (
    address: string,
    transaction: Uint8Array,
  ) => Promise<Uint8Array>;
}

/** How the name of every Solana network begins, as wallets write it. */
const SOLANA_CHAINS = "solana:";

/** What the list says when this browser has no wallet to offer. */
const NO_WALLET =
  "No Solana wallet that can sign was found in this browser. Install a " +
  "wallet's browser extension, unlock it, then reload this page.";

/** What the list says above the wallets it offers. */
const PICK = "Pick the wallet to connect. Its own window asks you to approve.";

/**
 * A wallet's features, as far as the app uses them.
 *
 * @param wallet - The wallet.
 * @returns Its features.
 */
function featuresOf(wallet: Wallet): Features {
  return wallet.features as Features;
}

/**
 * Whether a wallet's refusal means the person said no.
 *
 * @param error - What the wallet threw.
 * @returns `true` for a rejection by the person.
 */
export function isRejection(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 4001 || /reject|denied|declin|cancel/i.test(messageOf(error));
}

/**
 * Builds the browser wallet, and the header's wallet button and menu.
 *
 * @param deps - What it uses from the rest of the page.
 * @returns The browser wallet.
 */
export function createWallets(deps: WalletsDeps): Wallets {
  const { info, notices } = deps;
  const registry = getWallets();
  const dialog = byId("gofurs-wallets", HTMLDialogElement);
  const status = byId("gofurs-wallets-status", HTMLParagraphElement);
  const list = byId("gofurs-wallet-list", HTMLUListElement);
  const connect = byId("gofurs-connect", HTMLButtonElement);
  const chip = byId("gofurs-wallet-chip", HTMLButtonElement);
  const chipText = byId("gofurs-wallet-chip-text", HTMLSpanElement);
  const menuName = byId("gofurs-wallet-menu-name", HTMLParagraphElement);
  const explorer = byId("gofurs-wallet-explorer", HTMLAnchorElement);
  let connected: Connected | null = null;
  /*- Counts the picks, so that a slow wallet's answer to an older
      pick is dropped. */
  let picks = 0;
  /*- What takes the focus once a wallet is connected; `null` for the
      button that opened the list, which the browser gives it back to. */
  let next: HTMLElement | null = null;

  const usable = (wallet: Wallet): boolean => {
    const features = featuresOf(wallet);
    return (
      features[StandardConnect] !== undefined &&
      features[SolanaSignTransaction] !== undefined
    );
  };

  const knowsNetwork = (account: WalletAccount): boolean =>
    account.chains.some((chain) => chain === info.walletChain);

  /**
   * The account to use: the first that names the app's network, else
   * the first of any Solana network, else the first that can sign a
   * Solana transaction.
   */
  const accountOf = (
    accounts: ReadonlyArray<WalletAccount>,
  ): WalletAccount | null =>
    accounts.find(knowsNetwork) ??
    accounts.find((account) =>
      account.chains.some((chain) => chain.startsWith(SOLANA_CHAINS)),
    ) ??
    accounts.find((account) =>
      account.features.some((feature) => feature === SolanaSignTransaction),
    ) ??
    null;

  const draw = (): void => {
    const address = connected?.account.address ?? null;
    setVisible(connect, address === null);
    setVisible(chip, address !== null);
    if (address === null || connected === null) {
      return;
    }
    chipText.textContent = elide(address);
    menuName.textContent = `${connected.wallet.name} · ${address}`;
    showAddress(explorer, info, address);
    explorer.textContent = `View on ${info.explorer.name}`;
  };

  const set = (next: Connected | null): void => {
    const before = connected?.account.address ?? null;
    if (next !== null && next.account.address !== before) {
      const { address } = next.account;
      pageLog.info(`[wallet] connected: ${next.wallet.name}, ${address}`);
    } else if (next === null && connected !== null) {
      const { name } = connected.wallet;
      pageLog.info(`[wallet] disconnected: ${name}, ${before ?? ""}`);
    }
    if (connected !== null && connected.wallet !== next?.wallet) {
      connected.forget();
    }
    connected = next;
    draw();
    const address = next?.account.address ?? null;
    if (address !== before) {
      deps.changed(address);
    }
  };

  const disconnect = (): void => {
    const wallet = connected?.wallet ?? null;
    set(null);
    /*- The wallet's button, and its menu with it, is gone. */
    connect.focus({ preventScroll: true });
    if (wallet !== null) {
      /*- The wallet is asked to forget the page too. One that cannot,
          or will not, changes nothing here. */
      void featuresOf(wallet)
        [StandardDisconnect]?.disconnect()
        .catch((error: unknown) => {
          pageLog.warn(
            `[wallet] ${wallet.name} did not forget the page: ` +
              reasonOf(error),
          );
        });
    }
  };

  /** Follows the wallet's own changes of account. */
  const listen = (wallet: Wallet): (() => void) =>
    featuresOf(wallet)[StandardEvents]?.on("change", (change) => {
      if (connected?.wallet !== wallet || change.accounts === undefined) {
        return;
      }
      const account = accountOf(change.accounts);
      if (account === null) {
        set(null);
        notices.show(
          "status",
          `${wallet.name} disconnected from this page.`,
          "wallet",
        );
      } else if (account.address !== connected.account.address) {
        set({ wallet, account, forget: connected.forget });
        notices.show(
          "status",
          `${wallet.name} switched to the account ${elide(account.address)}.`,
          "wallet",
        );
      }
    }) ?? (() => undefined);

  const pick = async (wallet: Wallet): Promise<void> => {
    picks += 1;
    const mine = picks;
    status.textContent = `Waiting for ${wallet.name}: approve the connection in its window.`;
    pageLog.info(`[wallet] ${wallet.name} is asked to connect`);
    try {
      const answer = await featuresOf(wallet)[StandardConnect]?.connect();
      if (mine !== picks) {
        return;
      }
      const account = accountOf(answer?.accounts ?? wallet.accounts);
      if (account === null) {
        pageLog.warn(`[wallet] ${wallet.name} shared no Solana account`);
        status.textContent =
          `${wallet.name} shared no Solana account. Pick a Solana ` +
          "account in the wallet, then try again.";
        return;
      }
      const same = connected?.wallet === wallet ? connected.forget : null;
      set({ wallet, account, forget: same ?? listen(wallet) });
      notices.clear("wallet");
      dialog.close();
      next?.focus({ preventScroll: true });
    } catch (error) {
      if (mine !== picks) {
        return;
      }
      const write = isRejection(error) ? pageLog.info : pageLog.warn;
      write(`[wallet] ${wallet.name} did not connect: ${reasonOf(error)}`);
      status.textContent = isRejection(error)
        ? `The connection to ${wallet.name} was not approved. Nothing was read.`
        : `${wallet.name} could not connect: ${messageOf(error)}`;
    }
  };

  const drawList = (): void => {
    const wallets = registry.get().filter(usable);
    status.textContent = wallets.length === 0 ? NO_WALLET : PICK;
    const names = wallets.map(({ name }) => name).join(", ");
    pageLog.info(
      `[wallet] able to sign, in this browser: ${wallets.length} found` +
        (names === "" ? "" : `, ${names}`),
    );
    list.replaceChildren(
      ...wallets.map((wallet) => {
        const item = cloneTemplate(
          "gofurs-wallet-option-template",
          HTMLLIElement,
        );
        part(item, "name", HTMLSpanElement).textContent = wallet.name;
        item.querySelector("button")?.addEventListener("click", () => {
          void pick(wallet);
        });
        return item;
      }),
    );
  };

  const choose = (focusNext: HTMLElement | null): void => {
    next = focusNext;
    drawList();
    /*- Closing the list drops the answer of a pick still waiting. */
    void askDialog(dialog).then(() => {
      picks += 1;
    });
  };

  /*- A wallet that announces itself late joins the open list. */
  registry.on("register", () => {
    if (dialog.open) {
      drawList();
    }
  });
  registry.on("unregister", (...gone) => {
    if (connected !== null && gone.includes(connected.wallet)) {
      set(null);
    }
    if (dialog.open) {
      drawList();
    }
  });
  /*- These three are gone from the page once a wallet is connected, or
      stand in the closed menu of the wallet's own button. */
  for (const opener of [
    connect,
    byId("gofurs-connect-inline", HTMLButtonElement),
    byId("gofurs-wallet-change", HTMLButtonElement),
  ]) {
    opener.addEventListener("click", () => {
      choose(chip);
    });
  }
  byId("gofurs-wallet-disconnect", HTMLButtonElement).addEventListener(
    "click",
    disconnect,
  );
  byId("gofurs-wallet-copy", HTMLButtonElement).addEventListener(
    "click",
    () => {
      const address = connected?.account.address ?? null;
      if (address !== null) {
        void deps.copy(address, "Address", null).then((said) => {
          notices.show("status", said, "copied");
        });
      }
    },
  );
  draw();

  return {
    address: () => connected?.account.address ?? null,
    name: () => connected?.wallet.name ?? null,
    choose: () => {
      choose(null);
    },
    sign: async (address, transaction) => {
      const now = connected;
      if (now === null || now.account.address !== address) {
        throw new Error(
          `Connect the wallet ${elide(address)} to sign this transaction.`,
        );
      }
      const feature = featuresOf(now.wallet)[SolanaSignTransaction];
      if (feature === undefined) {
        throw new Error(`${now.wallet.name} cannot sign without sending.`);
      }
      /*- The network is named only to a wallet that lists it. Another
          wallet signs all the same: the app sends the transaction to
          its own network itself. */
      const [output] = await feature.signTransaction({
        account: now.account,
        transaction,
        ...(knowsNetwork(now.account)
          ? { chain: info.walletChain as `${string}:${string}` }
          : {}),
      });
      if (output === undefined) {
        throw new Error(`${now.wallet.name} returned no transaction.`);
      }
      return output.signedTransaction;
    },
  };
}
