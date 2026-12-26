/**
 * What the Settings and Help menus open: the contract addresses, the
 * network connection, About, and the Disclosure again. It also holds
 * the Buy button, which asks before it leaves the app.
 *
 * - **Contract Addresses** lists every account the app reads or names
 *   in a transaction, as the server gives them with each read of the
 *   pool. Each opens on the block explorer, and can be copied.
 * - **Network Connection** lists the rpc endpoints by name, which one
 *   is in use, and how each one's last check went
 *   (`lib/rpc/rpc-decider.ts`). A dot on the menu item gives the gist.
 * - **Buy** first shows what the person should know before they go:
 *   the linked site is not this app's, and other exchanges exist. Only
 *   the dialog's own link leaves, in a new browser tab.
 *
 * @module
 */
import type { RpcStatus } from "../../../lib/rpc/rpc-decider.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import type { NamedAccount } from "../../../lib/staking/named-accounts.ts";
import { getJson } from "../../../lib/ui/api.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import type { AppInfo } from "../server/routes.ts";
import type { Copier } from "./copy.ts";
import { openDialog } from "./dialogs.ts";
import type { Disclosure } from "./disclosure.ts";
import type { Help } from "./help.ts";
import { showAddress } from "./links.ts";

/** What the dialogs use from the rest of the page. */
export interface SettingsDeps {
  /** What the server told the page when it opened. */
  readonly info: AppInfo;
  /** Copies a text to the clipboard. */
  readonly copy: Copier;
  /** The explanations behind each circled "i". */
  readonly help: Help;
  /** The Disclosure. */
  readonly disclosure: Disclosure;
}

/** The Settings and Help dialogs. */
export interface SettingsDialogs {
  /** Takes the accounts of the latest read of the pool. */
  readonly setAccounts: (accounts: ReadonlyArray<NamedAccount>) => void;
  /** Reads the network connection again. */
  readonly readRpc: () => void;
}

/** How an endpoint's state is shown: its dot, and its words. */
const STATES: Readonly<
  Record<
    RpcStatus["endpoints"][number]["state"],
    { readonly dot: string; readonly says: string }
  >
> = {
  "in use": { dot: "gofurs-dot-good", says: "In use: it answers." },
  standby: { dot: "gofurs-dot-good", says: "Ready to take over." },
  failing: {
    dot: "gofurs-dot-warning",
    says: "Failing: too many of its answers were errors.",
  },
  down: {
    dot: "gofurs-dot-error",
    says: "Down: its last check found it out of reach or unwell.",
  },
  "other network": {
    dot: "gofurs-dot-error",
    says: "Left out: it serves another network.",
  },
};

/** What the dialog says when the connection could not be read. */
const RPC_NOT_READ =
  "The app on this computer did not answer, so the network connection " +
  "is not known.";

/**
 * The gist of the network connection.
 *
 * @param status - The rpc endpoints, as the server gives them.
 * @param network - The network's name, as the page shows it.
 * @returns The dot's class, and a sentence.
 */
export function rpcGist(
  status: RpcStatus,
  network: string,
): {
  readonly dot: string;
  readonly says: string;
} {
  if (status.holdRemainingMs > 0) {
    const seconds = Math.ceil(status.holdRemainingMs / 1_000);
    return {
      dot: "gofurs-dot-error",
      says:
        `No endpoint of ${network} answers. The app tries again ` +
        `in ${seconds} s. Nothing is lost meanwhile.`,
    };
  }
  const first = status.endpoints.find((endpoint) => endpoint.primary);
  if (first !== undefined && first.name !== status.current) {
    return {
      dot: "gofurs-dot-warning",
      says:
        `Connected to ${network} through ${status.current}, a ` +
        `standby: ${first.name} was failing.`,
    };
  }
  return {
    dot: "gofurs-dot-good",
    says: `Connected to ${network} through ${status.current}.`,
  };
}

/**
 * Builds the dialogs, and makes the menu items and the Buy button open
 * them.
 *
 * @param deps - What they use from the rest of the page.
 * @returns The dialogs.
 */
export function createSettingsDialogs(deps: SettingsDeps): SettingsDialogs {
  const { info } = deps;
  const addresses = byId("gofurs-addresses", HTMLDialogElement);
  const addressList = byId("gofurs-address-list", HTMLUListElement);
  const rpc = byId("gofurs-rpc", HTMLDialogElement);
  const rpcStatus = byId("gofurs-rpc-status", HTMLParagraphElement);
  const rpcList = byId("gofurs-rpc-list", HTMLUListElement);
  const dot = byId("gofurs-rpc-dot", HTMLSpanElement);
  const dotText = byId("gofurs-rpc-dot-text", HTMLSpanElement);
  const buy = byId("gofurs-buy", HTMLButtonElement);
  const buyDialog = byId("gofurs-buy-dialog", HTMLDialogElement);
  const buyGo = byId("gofurs-buy-go", HTMLAnchorElement);
  /*- The accounts the list was last written for. */
  let listed = "";

  const setDot = (kind: string, says: string): void => {
    dot.className = `gofurs-dot ${kind}`;
    dotText.textContent = ` (${says})`;
  };

  const drawRpc = (status: RpcStatus): void => {
    const gist = rpcGist(status, info.network);
    setDot(gist.dot, gist.says);
    rpcStatus.textContent = gist.says;
    rpcList.replaceChildren(
      ...status.endpoints.map((endpoint) => {
        const item = cloneTemplate("gofurs-rpc-template", HTMLLIElement);
        const state = STATES[endpoint.state];
        part(item, "dot", HTMLSpanElement).classList.add(state.dot);
        part(item, "name", HTMLSpanElement).textContent = endpoint.name;
        const tag = part(item, "tag", HTMLSpanElement);
        tag.textContent = endpoint.primary ? "first choice" : "standby";
        part(item, "state", HTMLParagraphElement).textContent = state.says;
        return item;
      }),
    );
  };

  const rpcReader = latest<null, RpcStatus>({
    load: (_ask, signal) => getJson<RpcStatus>(API_PATHS.rpc, signal),
    draw: drawRpc,
    fail: () => {
      setDot("gofurs-dot-warning", RPC_NOT_READ);
      rpcStatus.textContent = RPC_NOT_READ;
    },
  });
  const readRpc = (): void => {
    void rpcReader.ask(null);
  };

  const drawAccounts = (accounts: ReadonlyArray<NamedAccount>): void => {
    addressList.replaceChildren(
      ...accounts.map((account) => {
        const item = cloneTemplate("gofurs-address-template", HTMLLIElement);
        const copied = part(item, "copied", HTMLSpanElement);
        part(item, "label", HTMLSpanElement).textContent = account.label;
        part(item, "copy-what", HTMLSpanElement).textContent =
          ` the address of ${account.label}`;
        part(item, "copy", HTMLButtonElement).addEventListener("click", () => {
          void deps.copy(account.address, "Address", copied);
        });
        showAddress(
          part(item, "address", HTMLAnchorElement),
          info,
          account.address,
          true,
        );
        part(item, "about", HTMLParagraphElement).textContent = account.about;
        return item;
      }),
    );
  };

  byId("gofurs-open-addresses", HTMLButtonElement).addEventListener(
    "click",
    () => {
      openDialog(addresses);
    },
  );
  byId("gofurs-open-rpc", HTMLButtonElement).addEventListener("click", () => {
    readRpc();
    openDialog(rpc);
  });
  byId("gofurs-open-about", HTMLButtonElement).addEventListener("click", () => {
    openDialog(byId("gofurs-about", HTMLDialogElement));
  });
  byId("gofurs-open-disclosure", HTMLButtonElement).addEventListener(
    "click",
    deps.disclosure.show,
  );
  byId("gofurs-about-version", HTMLParagraphElement).textContent =
    `${info.name} ${info.version}, on ${info.network}.`;
  byId("gofurs-footer-line", HTMLParagraphElement).textContent =
    `${info.name} ${info.version} · ${info.network}`;

  buy.textContent = info.buy.label;
  buyGo.href = info.buy.url;
  byId("gofurs-buy-address", HTMLSpanElement).textContent = info.buy.url;
  setVisible(buy, true);
  buy.addEventListener("click", () => {
    byId("gofurs-buy-body", HTMLDivElement).replaceChildren(
      ...deps.help.textOf("buy"),
    );
    openDialog(buyDialog);
  });
  /*- The link leaves in a new tab by itself. The dialog only closes. */
  buyGo.addEventListener("click", () => {
    buyDialog.close();
  });

  return {
    setAccounts: (accounts) => {
      const names = accounts
        .map((account) => `${account.label} ${account.address}`)
        .join("\n");
      if (names !== listed) {
        listed = names;
        drawAccounts(accounts);
      }
    },
    readRpc,
  };
}
