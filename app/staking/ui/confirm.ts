/**
 * The question the page asks before it prepares a transaction: what
 * the action does, in a few facts, a warning where one is due, and two
 * buttons. Going back changes nothing. Continuing leads to the wallet,
 * which shows the transaction itself and has the last word.
 *
 * @module
 */
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { askDialog } from "./dialogs.ts";
import type { Piece, TokenMarks } from "./marks.ts";

/** One fact of an action. */
export interface ConfirmFact {
  /** What the fact is. */
  readonly label: string;
  /** Its value, as a line's pieces. */
  readonly value: ReadonlyArray<Piece>;
  /** Sentences below the value, each on a line of its own. */
  readonly notes?: ReadonlyArray<string>;
}

/** What the page asks the person to confirm. */
export interface Confirmation {
  /** The dialog's title, such as `Confirm Your Stake`. */
  readonly title: string;
  /** The action's facts, in order. */
  readonly facts: ReadonlyArray<ConfirmFact>;
  /** A warning; `null` when none is due. */
  readonly warning: string | null;
}

/**
 * Asks the person to confirm an action.
 *
 * @param what - What to confirm.
 * @returns `true` when they chose to continue to the wallet.
 */
export type Confirm = (what: Confirmation) => Promise<boolean>;

/** The value of the button that continues. */
const GO = "go";

/**
 * Builds the question.
 *
 * @param marks - Writes amounts of tokens.
 * @returns The question.
 */
export function createConfirm(marks: TokenMarks): Confirm {
  const dialog = byId("gofurs-confirm", HTMLDialogElement);
  const title = byId("gofurs-confirm-title", HTMLHeadingElement);
  const facts = byId("gofurs-confirm-facts", HTMLDListElement);
  const warning = byId("gofurs-confirm-warning", HTMLParagraphElement);
  return async (what) => {
    title.textContent = what.title;
    facts.replaceChildren(
      ...what.facts.map((fact) => {
        const row = cloneTemplate("gofurs-fact-template", HTMLDivElement);
        part(row, "label", HTMLElement).textContent = fact.label;
        marks.put(part(row, "value", HTMLElement), ...fact.value);
        for (const text of fact.notes ?? []) {
          const note = cloneTemplate("gofurs-fact-note-template", HTMLElement);
          note.textContent = text;
          row.append(note);
        }
        return row;
      }),
    );
    warning.textContent = what.warning ?? "";
    setVisible(warning, what.warning !== null);
    return (await askDialog(dialog)) === GO;
  };
}
