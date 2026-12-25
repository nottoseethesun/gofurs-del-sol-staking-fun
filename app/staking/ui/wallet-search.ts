/**
 * The search for a wallet in the heat maps of the Stats section.
 *
 * The server looks a wallet up: it knows every holder, and the page
 * only the ones the heat maps show. So a search is a read of the
 * section with the address in it (`stats-panel.ts`), and what the read
 * found comes back with the heat maps (`HeatmapView.search`). The
 * address searched for is kept here, so that every later read asks for
 * the same view.
 *
 * The text is checked here first, so that a slip of the keys is told
 * at once, beside the field: an address is 32 to 44 letters and
 * digits, without the zero. The server has the last word, and what it
 * calls no address is told the same way.
 *
 * What a search found is said under the field, in a line a screen
 * reader says by itself. A line is written only when its words change,
 * since a screen reader says it again each time it is written.
 *
 * @module
 */
import type { HeatmapView } from "../../../lib/staking/stats.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { countText, elide } from "./format.ts";

/** The search for a wallet in the heat maps. */
export interface WalletSearch {
  /** The address searched for; empty when there is none. */
  readonly wallet: () => string;
  /** Says what a read found of the address searched for. */
  readonly show: (heat: HeatmapView) => void;
}

/** What the search says of text that is no Solana address. */
const NOT_AN_ADDRESS =
  "That does not look like a Solana wallet address. An address is 32 " +
  "to 44 letters and digits.";

/** What the search says of an address that holds none of the token. */
const ABSENT =
  "No holder has that address. The heat maps show the largest holders.";

/**
 * What an address may be, before the server looks at it: 32 to 44
 * letters and digits, without the zero. The server finds a wallet
 * whatever the case of its letters, so the case is not checked here.
 */
const ADDRESS = /^[1-9A-Za-z]{32,44}$/;

/**
 * Says where a wallet that was found stands.
 *
 * @param heat - The heat maps of a read that found the wallet.
 * @param typed - The address as it was typed.
 * @returns The sentence for the line under the field.
 */
function foundText(heat: HeatmapView, typed: string): string {
  const wallet = elide(heat.wallet ?? typed);
  const rank = heat.highlight;
  if (rank === null) {
    return `${wallet} is among the holders.`;
  }
  if (heat.mode === "top") {
    return (
      `${wallet} is number ${countText(rank)} of the largest holders. ` +
      `Its square is outlined in both maps.`
    );
  }
  /*- The server shows as many wallets on each side as it is set to
      (`HeatmapView.neighbors`). Fewer stand below a wallet near the
      end of the ranking, so the squares themselves are counted. */
  const above = heat.cells.filter((cell) => cell.rank < rank).length;
  const below = heat.cells.filter((cell) => cell.rank > rank).length;
  const wallets = (count: number): string =>
    count === 1 ? "1 wallet" : `${countText(count)} wallets`;
  return (
    `The heat maps now show the ${wallets(above)} above and the ` +
    `${wallets(below)} below ${wallet}, which is number ${countText(rank)}.`
  );
}

/**
 * Wires the search form of the heat maps.
 *
 * @param changed - Called when the address searched for changes: the
 *   section then reads again.
 * @returns The search.
 * @throws When the page lacks a part of the form.
 */
export function createWalletSearch(changed: () => void): WalletSearch {
  const form = byId("gofurs-search-form", HTMLFormElement);
  const input = byId("gofurs-search", HTMLInputElement);
  const error = byId("gofurs-search-error", HTMLParagraphElement);
  const status = byId("gofurs-search-status", HTMLParagraphElement);
  const clear = byId("gofurs-search-clear", HTMLButtonElement);
  /*- The address searched for; empty for none. */
  let searched = "";
  /*- What the two lines say now. */
  let erred = "";
  let said = "";

  const setError = (message: string): void => {
    if (message !== erred) {
      erred = message;
      error.textContent = message;
    }
    input.setAttribute("aria-invalid", String(message !== ""));
  };
  const setStatus = (message: string): void => {
    if (message !== said) {
      said = message;
      status.textContent = message;
      setVisible(status, message !== "");
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const typed = input.value.trim();
    if (!ADDRESS.test(typed)) {
      setError(NOT_AN_ADDRESS);
      input.focus();
      return;
    }
    setError("");
    searched = typed;
    changed();
  });
  input.addEventListener("input", () => {
    setError("");
  });
  clear.addEventListener("click", () => {
    const had = searched !== "";
    searched = "";
    input.value = "";
    setError("");
    setStatus("");
    input.focus();
    if (had) {
      changed();
    }
  });

  return {
    wallet: () => searched,
    show: (heat) => {
      if (heat.search === "found") {
        setStatus(foundText(heat, searched));
      } else if (heat.search === "absent") {
        setStatus(ABSENT);
      } else {
        setStatus("");
      }
      if (heat.search === "invalid") {
        /*- The heat maps show the largest holders, as they do with no
            search. So no later read asks for this text again. */
        searched = "";
        setError(NOT_AN_ADDRESS);
      }
    },
  };
}
