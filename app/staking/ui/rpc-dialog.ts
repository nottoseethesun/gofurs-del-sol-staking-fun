/**
 * Settings → Network Connection: the rpc endpoints through which the app
 * reaches the network, in the order it asks them, which one is in use,
 * and how each one's last check went (`lib/rpc/rpc-decider.ts`). A
 * person ranks them by dragging them up and down
 * (`lib/ui/rank-list.ts`).
 *
 * The initial order is the server's (`config/defaults/rpc.json`). The
 * one a person sets is kept in this browser (`local-settings.ts`), and
 * takes precedence: each request brings it along, and the server uses it
 * for that request (`lib/chain/chain-orders.ts`).
 *
 * - **A move holds at once.** The order is the person's own setting, so
 *   this browser stores it and shows it. How the endpoints stand in the
 *   new order is for the server to say, and is asked right after.
 * - **The list stays current while the dialog is open.** It is read
 *   again every few seconds. A row is changed in its place and never
 *   drawn anew, so the focus stays where it is.
 * - **An endpoint is told by its name**, and never by its address, which
 *   can hold a key.
 *
 * @module
 */
import { ranked } from "../../../lib/rpc/ranked.ts";
import type { RpcStatus } from "../../../lib/rpc/rpc-decider.ts";
import type { EndpointStatus } from "../../../lib/rpc/selection.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import { postJson } from "../../../lib/ui/api.ts";
import { byId, within } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { createRankList } from "../../../lib/ui/rank-list.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { openDialog, whileOpen } from "./dialogs.ts";
import {
  GIVEN_UP,
  choiceTag,
  endpointWords,
  nameMoves,
  placeWord,
  showDot,
  type DotWords,
} from "./endpoint-words.ts";
import { NOT_STORED, type LocalSettings } from "./local-settings.ts";
import { createSaidLine } from "./said-line.ts";

/** What the dialog uses from the rest of the client. */
export interface RpcDialogDeps {
  /** The network's name, as the page shows it. */
  readonly network: string;
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "orderAlong" | "set">;
}

/** The dialog, as the page's entry uses it. */
export interface RpcDialog {
  /** Reads the list again, for the dot on the menu item too. */
  readonly read: () => void;
}

/** An endpoint's row in the list. */
interface Row {
  readonly item: HTMLLIElement;
  readonly draw: (endpoint: EndpointStatus, place: number) => void;
}

/** What is said when the list could not be read. */
const NOT_READ: DotWords = {
  dot: "gofurs-dot-warning",
  says:
    "The app's server did not answer, so the network connection is not " +
    "known.",
};

/**
 * The gist of the network connection.
 *
 * @param status - The rpc endpoints, as the server gives them.
 * @param network - The network's name, as the page shows it.
 * @returns The dot's class, and a sentence.
 */
export function rpcGist(status: RpcStatus, network: string): DotWords {
  if (status.holdRemainingMs > 0) {
    const seconds = Math.ceil(status.holdRemainingMs / 1_000);
    return {
      dot: "gofurs-dot-error",
      says:
        `No endpoint of ${network} answers. The app tries again ` +
        `in ${seconds} s. Nothing is lost meanwhile.`,
    };
  }
  const inUse = status.endpoints.find(({ name }) => name === status.current);
  if (inUse !== undefined && inUse.why !== null) {
    return {
      dot: "gofurs-dot-warning",
      says:
        `The app reads ${network} through ${status.current}, which fails ` +
        "now. It keeps trying.",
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
 * Builds the dialog, and makes the Settings item open it.
 *
 * @param deps - What it uses from the rest of the client.
 * @returns The dialog.
 */
export function createRpcDialog(deps: RpcDialogDeps): RpcDialog {
  const { network, settings } = deps;
  const dialog = byId("gofurs-rpc", HTMLDialogElement);
  const gist = byId("gofurs-rpc-status", HTMLParagraphElement);
  const dot = byId("gofurs-rpc-dot", HTMLSpanElement);
  const dotText = byId("gofurs-rpc-dot-text", HTMLSpanElement);
  const said = createSaidLine(byId("gofurs-rpc-said", HTMLSpanElement));
  const rows = new Map<string, Row>();
  /*- The list as last drawn; none yet. */
  let last: RpcStatus | null = null;

  const showGist = (words: DotWords): void => {
    showDot(dot, words);
    dotText.textContent = ` (${words.says})`;
    /*- A screen reader says the line each time it is written. */
    if (gist.textContent !== words.says) {
      gist.textContent = words.says;
    }
  };

  const createRow = (name: string): Row => {
    const item = cloneTemplate("gofurs-rpc-template", HTMLLIElement);
    part(item, "name", HTMLSpanElement).textContent = name;
    nameMoves(item, name);
    return {
      item,
      draw: (endpoint, place) => {
        const words = endpointWords(endpoint);
        showDot(part(item, "dot", HTMLSpanElement), words);
        part(item, "tag", HTMLSpanElement).textContent = choiceTag(place);
        part(item, "state", HTMLParagraphElement).textContent = words.says;
      },
    };
  };

  const drawList = (status: RpcStatus): void => {
    last = status;
    const items = status.endpoints.map((endpoint, at) => {
      const row = rows.get(endpoint.name) ?? createRow(endpoint.name);
      rows.set(endpoint.name, row);
      row.draw(endpoint, at + 1);
      return row.item;
    });
    list.show(items);
  };

  /** Keeps the order a person made, and asks how it stands. */
  const keepOrder = (
    moved: HTMLLIElement,
    items: ReadonlyArray<HTMLLIElement>,
  ): void => {
    const names = items.flatMap((item) =>
      [...rows].filter(([, row]) => row.item === item).map(([name]) => name),
    );
    const at = items.indexOf(moved);
    const isStored = settings.set({ rpcOrder: names }) === "kept";
    said.sayAfterMove(
      `${names[at] ?? "The endpoint"} is now asked ${placeWord(at + 1)}.` +
        (isStored ? "" : ` ${NOT_STORED}`),
    );
    if (last !== null) {
      drawList({ ...last, endpoints: ranked(last.endpoints, names) });
    }
    read();
  };

  const list = createRankList({
    list: byId("gofurs-rpc-list", HTMLOListElement),
    scroller: within(dialog, ".gofurs-dialog-body", HTMLDivElement),
    moved: keepOrder,
    givenUp: () => {
      said.say(GIVEN_UP);
    },
  });

  const reader = latest<null, RpcStatus>({
    tag: "rpc",
    what: "how the rpc endpoints stand",
    load: (_ask, signal) =>
      postJson<RpcStatus>(API_PATHS.rpc, settings.orderAlong(), signal),
    draw: (status) => {
      if (status.current !== last?.current) {
        pageLog.info(`[rpc] the app reads the chain through ${status.current}`);
      }
      showGist(rpcGist(status, network));
      drawList(status);
      again.arm();
    },
    fail: () => {
      showGist(NOT_READ);
      again.arm();
    },
  });

  const read = (): void => {
    again.disarm();
    void reader.ask(null);
  };
  const again = whileOpen(dialog, read);

  dialog.addEventListener("close", () => {
    again.disarm();
    list.letGo();
    said.say("");
  });
  byId("gofurs-open-rpc", HTMLButtonElement).addEventListener("click", () => {
    openDialog(dialog);
    read();
  });

  return { read };
}
