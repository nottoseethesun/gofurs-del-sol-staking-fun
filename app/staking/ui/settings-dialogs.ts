/**
 * What the Settings menu opens: the contract addresses, and the
 * Disclosure again. It also holds the Buy button, which asks before it
 * leaves the app. The menu's other four dialogs have modules of their
 * own (`rpc-dialog.ts`, `providers-dialog.ts`, `kept-dialog.ts`,
 * `local-settings-dialog.ts`).
 *
 * - **Contract Addresses** lists every account the app reads or names
 *   in a transaction, as the server gives them with each read of the
 *   pool. Each opens on the block explorer, and can be copied.
 * - **Buy** first shows what the person should know before they go:
 *   the linked site is not this app's, and other exchanges exist. Only
 *   the dialog's own link leaves, in a new browser tab.
 *
 * @module
 */
import type { NamedAccount } from "../../../lib/staking/named-accounts.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import type { ClientInfo } from "./client-info.ts";
import type { Copier } from "./copy.ts";
import { openDialog } from "./dialogs.ts";
import type { Disclosure } from "./disclosure.ts";
import { DOT } from "./format.ts";
import type { Help } from "./help.ts";
import { showAddress } from "./links.ts";

/** What the dialogs use from the rest of the page. */
export interface SettingsDeps {
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Copies a text to the clipboard. */
  readonly copy: Copier;
  /** The explanations behind each circled "i". */
  readonly help: Help;
  /** The Disclosure. */
  readonly disclosure: Disclosure;
}

/** The Settings dialogs. */
export interface SettingsDialogs {
  /** Takes the accounts of the latest read of the pool. */
  readonly setAccounts: (accounts: ReadonlyArray<NamedAccount>) => void;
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
  const buy = byId("gofurs-buy", HTMLButtonElement);
  const buyDialog = byId("gofurs-buy-dialog", HTMLDialogElement);
  const buyGo = byId("gofurs-buy-go", HTMLAnchorElement);
  /*- The accounts the list was last written for. */
  let listed = "";

  const drawAccounts = (accounts: ReadonlyArray<NamedAccount>): void => {
    addressList.replaceChildren(
      ...accounts.map((account) => {
        const item = cloneTemplate("gofurs-address-template", HTMLLIElement);
        const copied = part(item, "copied", HTMLSpanElement);
        part(item, "label", HTMLSpanElement).textContent = account.label;
        part(item, "copy-what", HTMLSpanElement).textContent =
          ` the Address of ${account.label}`;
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
  byId("gofurs-open-disclosure", HTMLButtonElement).addEventListener(
    "click",
    deps.disclosure.show,
  );
  byId("gofurs-footer-line", HTMLParagraphElement).textContent =
    `${info.name} ${info.version}${DOT}${info.network}`;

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
  };
}
