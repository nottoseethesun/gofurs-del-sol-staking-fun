/**
 * The plain-English summary of a run of `npm run spec`, at most
 * {@link MAX_WORDS} words. It says what was checked, and whether
 * everything is as expected. When it is not, the summary says what
 * needs doing. It says what holds in every configuration checked. It
 * gives each configuration's search in full, and the mutants in brief
 * (`summary-searches.ts`). The summary also explains each known race
 * the models still show, and each new failure. `index.ts` logs it, and
 * writes it to `logs/spec-report.txt`, over the last run's.
 *
 * What needs doing comes first. So a summary cut short never loses a
 * new failure. It is cut to stay within its word limit. It loses the
 * searches' figures, then explanations of known races.
 *
 * @module
 */
import {
  count,
  mutantsInBrief,
  searchesInBrief,
  searchesInFull,
} from "./summary-searches.ts";
import type { Measures, Verdict } from "./verdict.ts";

/**
 * How one property's checks ended. A mutant's is `mutantFails` or
 * `mutantHolds`. `mutantFails` is as it must be, with its rule switched
 * off. `mutantHolds` is a race the model can no longer see.
 */
export type OutcomeKind =
  | "holds"
  | "knownFails"
  | "newFails"
  | "nowHolds"
  | "mutantFails"
  | "mutantHolds"
  | "unsettled";

/** One property's outcome, in one configuration of one model. */
export interface Outcome {
  readonly model: string;
  /** The configuration's name, such as `current design`. */
  readonly run: string;
  readonly property: string;
  readonly kind: OutcomeKind;
  /** Why its search did not settle, when it did not. */
  readonly why?: string;
  /** Its counterexample's trail, when kept. */
  readonly trail?: string;
  /** Whether a mutant's search found it: a design rule switched off. */
  readonly mutant?: boolean;
}

/** One search, as pan reported it. */
export interface SearchRecord {
  readonly model: string;
  /** The configuration's name, or the mutant's flags. */
  readonly run: string;
  /** The claim searched: one property, or those expected to hold, joined. */
  readonly claim: string;
  /** Whether it was a mutant's. */
  readonly mutant: boolean;
  /** How it ended. */
  readonly kind: Verdict["kind"];
  readonly measures: Measures;
  /** How long it took, in seconds. */
  readonly seconds: number;
}

/** What a summary says of the run itself. */
export interface RunFacts {
  /** When the run ended. */
  readonly ended: Date;
  /** How long it took, in seconds. */
  readonly seconds: number;
  /** The most RAM any one search could use, in MB. */
  readonly budgetMb: number;
  /** Whether a stop cut the run short. */
  readonly stopped: boolean;
}

/** The folder the report is written to, from the repository's root. */
export const REPORT_FOLDER = "logs";

/** The report file's name, in {@link REPORT_FOLDER}. */
export const REPORT_FILE = "spec-report.txt";

/**
 * The most words a summary may hold: the project owner's limit of
 * 2026-10-24.
 */
export const MAX_WORDS = 1000;

/** The most new failures, or fixed known ones, a summary names; the log names all. */
const MOST_NAMED = 10;

/** What each property that holds means, in plain words. */
export const HOLDS: Readonly<Record<string, string>> = {
  oneOnItsWay: "a wallet never has two transactions on their way at once",
  endedStays:
    "a transaction that settled, was declined or was replaced never " +
    "changes again",
  declineSparesSent:
    'a late "declined" never ends a transaction that is on its way',
  oneFollower: "the signed bytes arriving again start nothing new",
  latestKnowsSending:
    "the transaction on its way is always the wallet's latest, so the " +
    "check for one sees it",
  oneRead: "one read of the chain runs at a time, however many ask",
  freshReadAfterAsk:
    "a request for a fresh value is answered by a read that began after " +
    "it asked",
  forgottenNotServed:
    "once a kept value is forgotten, no later request is answered by it, " +
    "nor by a read that began before",
  failureForgotten: "a failed read's error answers only those who waited",
  settledWithItsFigures:
    "a page told that a transaction settled is shown figures read after " +
    "it settled",
  latestDrawn: "the page shows the answer to the last read it asked for",
  oneRequestPerClick:
    "an action's button sends its request once, until that request answers",
  txNeverOlder:
    "the page never puts an older state of a transaction over a newer one",
  noChangeMissed:
    "the page's wait for a transaction's news is never held open while " +
    "there is news",
  followsNewest:
    "the page never goes back from a transaction to one prepared before it",
  oneAutomaticPrompt:
    "only the tab that prepared a transaction asks the wallet to sign " +
    "it, unasked",
  signsOwnWallet:
    "a wallet is never asked to sign a transaction prepared for another",
  consentFirst: "the page stores no history before the person lets it",
  stoppedStays:
    "a page that stopped storing the history stores nothing more until it " +
    "is opened again",
  newerStays:
    "a page never stores an older reading of the history over a newer one " +
    "it can see",
  goneNotPutBack:
    "a page that had a stored history, and finds it gone, never puts it back",
  deletedIsGone:
    "once every open page has heard that the stored history was deleted, " +
    "nothing is stored until a page is opened again",
  stopNeedsDeletion:
    "a page stops storing only when the history was deleted while the page " +
    "was open",
  otherTabStays:
    "a changed list of history providers is stored only over the list it " +
    "was made from",
  clearedIsGone:
    "once every tab has heard that the settings were cleared, no change " +
    "asked for before is stored",
  laterMoveHolds: "of two moves of a row, the later one holds",
  failedGoesBack: "a row whose move failed goes back",
  changeAnswered:
    "each change of the list is made or refused with a word, but for a " +
    "move that a newer one replaces",
  drawnAsSet:
    "a page draws how the rpc services stand in the order that its own " +
    "person set last",
  stopReachesAll:
    "the app's stop ends whatever goes on through any order or list",
  preparedIsKnown:
    "a signed transaction is checked by an endpoint that knows the block " +
    "it was prepared from",
  readSinceLanding:
    "no read made after a transaction settled shows the chain from before " +
    "it, in any order",
  holdOnlyAllDown:
    "every rpc request is held only while no endpoint has passed its " +
    "latest check",
  oneDecision:
    "a move to another rpc endpoint and the return to the first never " +
    "run at once",
  holdStartsOver:
    "no rpc endpoint is put in use while every request is held, so the " +
    "list starts over from the first after it",
};

/**
 * What goes wrong when each property fails, in plain words, step by
 * step. A failure's sentence in the summary ends with its property's.
 */
export const RACES: Readonly<Record<string, string>> = {
  oneOnItsWay:
    "Two transactions of one wallet were on their way at once. Each was " +
    "built on the chain as it stood before the other, so the second may " +
    "fail, or do what the person no longer means. A transaction may be " +
    "prepared only while none of the wallet's is being sent, and that " +
    "must be decided in the step that registers it.",
  endedStays:
    "A transaction changed after it had ended. One that settled, was " +
    "declined or was replaced must stay as it is: a replaced one that is " +
    "signed after all would be sent beside its replacement.",
  declineSparesSent:
    'A "declined" ended a transaction that was already on its way. The ' +
    "page would say nothing was sent while the chain settles it. A " +
    "decline counts only while the transaction waits for its signature.",
  oneFollower:
    "The same signed bytes started a second follower. The page repeats " +
    "a request whose answer was lost, so the bytes can arrive twice. The " +
    "second arrival must start nothing, and get the same answer.",
  latestKnowsSending:
    "A transaction was on its way that was not the wallet's latest. The " +
    "check for a transaction on its way looks at the latest alone, so it " +
    "would let another be prepared.",
  oneRead:
    "Two reads of the same thing ran at once. The public rpc endpoints " +
    "refuse such bursts. A request that finds a read under way must " +
    "wait for it, or for the one after it.",
  freshReadAfterAsk:
    "A request for a fresh value was answered by a read that began " +
    "before it asked. That read may have looked at the chain before the " +
    "change the request is there to show, so the page would show the " +
    "old figures as new.",
  forgottenNotServed:
    "A request was answered by a value that had been forgotten, or by a " +
    "read that began before the forgetting. The forgetting follows a " +
    "settled transaction, so the page would show the figures from " +
    "before it.",
  failureForgotten:
    "A request was answered by the error of a read that had failed " +
    "before it asked. A failed read must be forgotten, so that the next " +
    "request reads again.",
  settledWithItsFigures:
    "A page was told that a transaction settled, beside figures read " +
    "before it settled: a stake shown as landed, and missing from the " +
    "list. The kept figures must be forgotten in the step that settles " +
    "the transaction, and the transaction's state taken before the " +
    "figures are waited for.",
  latestDrawn:
    "The page drew an older answer over a newer one. Answers arrive in " +
    "any order, so each read must count itself, and draw only if no " +
    "other was asked for since.",
  oneRequestPerClick:
    "A second click sent an action's request again while the first was " +
    "still running. The action's buttons must be disabled until its " +
    "request answers.",
  txNeverOlder:
    "The page put an older state of a transaction over a newer one. An " +
    "overview's answer holds the transaction as it stood before the " +
    "figures were read, which can be older than the news the page " +
    "already has. A state is taken only when its version is newer.",
  noChangeMissed:
    "The page's wait for news was held open though the transaction had " +
    "changed. The server must compare the version and start to wait in " +
    "one step, so that no change falls between the two.",
  followsNewest:
    "The page went back to a transaction prepared before the one it " +
    "follows. As it takes up a transaction it prepared, it must ask for " +
    "the overview again, which drops the answer of one asked before, " +
    "and it must drop late news of a transaction it no longer follows.",
  oneAutomaticPrompt:
    "Two tabs asked the wallet to sign the same transaction, unasked. " +
    "Only the tab that prepared it may ask by itself. Another tab " +
    "offers a button.",
  signsOwnWallet:
    "The connected wallet was asked to sign a transaction prepared for " +
    "another. When the wallet changes while a transaction is prepared, " +
    "that transaction must be declined, unsigned.",
  consentFirst:
    "The page stored the history before the person had let it. In Safari " +
    "a notice comes first, and closing the tab must leave nothing stored.",
  stoppedStays:
    "A page stored the history after it had stopped. The history can be " +
    "deleted while the page waits for the app's answer, so whether it may " +
    "store must be looked at again in the step that writes.",
  newerStays:
    "A page stored an older reading over a newer one that its browser " +
    "showed it. The storage must be read again in the step that writes, " +
    "and of two readings the later one stays.",
  goneNotPutBack:
    "A page that had a stored history found it gone, and stored it again. " +
    "The browser's news of a deletion can come a moment late, so an empty " +
    "storage must itself count as one.",
  deletedIsGone:
    "Every open page had heard that the history was deleted, and it was " +
    "still stored. A page can write before it hears, so it must remove " +
    "its own write as the news arrives.",
  stopNeedsDeletion:
    "A page stopped storing though nothing had been deleted since it was " +
    "opened. The stop must end with the page, and an empty storage counts " +
    "as a deletion only to a page that had found something there.",
  otherTabStays:
    "A changed list of history providers was stored over one that another " +
    "tab had set meanwhile. The list set must be compared, in the step " +
    "that writes, with the one the change was made from.",
  clearedIsGone:
    "Every tab had heard that the settings were cleared, and a change " +
    "asked for before was stored. A clearing must turn down each change " +
    "under way, and a tab must remove a write that crossed it.",
  laterMoveHolds:
    "A row was moved twice, and the later move was turned down for the " +
    "earlier. The answer to a move that a newer one replaced must store " +
    "nothing.",
  failedGoesBack:
    "A row stayed where it was put though its move had failed. It must go " +
    "back in the step that says so.",
  changeAnswered:
    "A change of the list was dropped without a word. A read must not take " +
    "its place, only one change may wait for a move, and it is made " +
    "however the move ends.",
  drawnAsSet:
    "A page drew an order that its person had not set, or had set before. " +
    "The server must go by what each request brings, and the page ask " +
    "again in the step that changes the order.",
  stopReachesAll:
    "Work went on after the app's stop. An order in use must be kept, a " +
    "list that is let go must end its reads, and one opened after the stop " +
    "must be told of it.",
  preparedIsKnown:
    "A signed transaction was checked by an endpoint behind the one it was " +
    "prepared through, which finds it expired. A signature must bind the " +
    "check to the newest slot seen.",
  readSinceLanding:
    "A read made after a transaction settled showed the chain from before " +
    "it. As it settles, the slot it landed in must bind the reads of every " +
    "order.",
  holdOnlyAllDown:
    "Every rpc request was held while an endpoint was known to answer. " +
    "A move and the return to the first endpoint must never overlap: " +
    "the return could switch back to the first endpoint just before the " +
    "move holds every request.",
  oneDecision:
    "A move to another rpc endpoint and the return to the first ran at " +
    "once. Each decides which endpoint is in use, from checks the other " +
    "does not see. While the return checks, a failure must start no " +
    "move, and while a move runs, no return may start.",
  holdStartsOver:
    "An endpoint was put in use while every rpc request was held. After " +
    "the hold the list must start over from the first endpoint. A request " +
    "sent just before the hold can fail in it, and must start no move.",
};

/**
 * Counts a text's words.
 *
 * @param text - The text.
 * @returns How many words it holds.
 */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== "").length;
}

/** What follows a text that was cut to fit the summary. */
const CUT_SHORT = "… (cut short: the log has all of it)";

/** The most words of a search's own account that the summary quotes. */
const WHY_WORDS = 40;

/**
 * Cuts a text to its first words. The log always holds the whole text,
 * so nothing a run said is lost.
 *
 * @param text - The text.
 * @param most - The most words to keep.
 * @returns The text, when it holds no more words than that. Otherwise
 *   its first words, and a note that it was cut.
 */
function firstWords(text: string, most: number): string {
  const words = text.split(/\s+/).filter((word) => word !== "");
  return words.length <= most
    ? text
    : `${words.slice(0, Math.max(0, most)).join(" ")} ${CUT_SHORT}`;
}

/**
 * Names where an outcome was found.
 *
 * @param outcome - The outcome.
 * @returns For example `oneRead in cache (current design)`.
 */
function where(outcome: Outcome): string {
  return `${outcome.property} in ${outcome.model} (${outcome.run})`;
}

/**
 * Joins phrases into a list, the last after "and".
 *
 * @param phrases - The phrases.
 * @returns For example `a; b; and c`.
 */
function listOf(phrases: ReadonlyArray<string>): string {
  if (phrases.length < 2) {
    return phrases.join("");
  }
  return `${phrases.slice(0, -1).join("; ")}; and ${phrases.at(-1) ?? ""}`;
}

/**
 * Names at most {@link MOST_NAMED} of a kind, and how many more there are.
 *
 * @param sentences - One sentence for each.
 * @param one - What one more is, such as `new failure`.
 * @param many - What more than one are, such as `new failures`.
 * @returns The sentences named, and one for the rest.
 */
function atMost(
  sentences: Array<string>,
  one: string,
  many: string,
): Array<string> {
  const more = sentences.length - MOST_NAMED;
  return more <= 0
    ? sentences
    : [
        ...sentences.slice(0, MOST_NAMED),
        `${count(more, `more ${one}`, `more ${many}`)}: the log names ` +
          `${more === 1 ? "it" : "each"}.`,
      ];
}

/**
 * The sentences on what needs doing. They cover each new failure, and
 * each known failure that now holds. They also cover the searches that
 * did not settle.
 *
 * @param outcomes - Every property's outcome.
 * @returns The sentences, most urgent first.
 */
function needs(outcomes: ReadonlyArray<Outcome>): Array<string> {
  const of = (kind: OutcomeKind): Array<Outcome> =>
    outcomes.filter((outcome) => outcome.kind === kind);
  const fails = of("newFails").map((outcome) => {
    const race = RACES[outcome.property];
    return (
      `${where(outcome)} FAILS, and is not a known failure.` +
      (race === undefined ? "" : ` ${race}`) +
      (outcome.trail === undefined ? "" : ` Its trail: ${outcome.trail}.`)
    );
  });
  const fixed = of("nowHolds").map(
    (outcome) =>
      `${where(outcome)} now holds: take it off that configuration's ` +
      "known failures in scripts/spec/runs.ts.",
  );
  const blind = of("mutantHolds").map(
    (outcome) =>
      `${where(outcome)} holds, though that switches off the rule it ` +
      "guards: the model no longer sees the race the rule closes, so its " +
      "passes prove less. A change to the model cut what the race needs: " +
      "undo it, or ask the user.",
  );
  const unsettled = of("unsettled").map(
    (outcome) =>
      `${where(outcome)} is not settled: ` +
      `${firstWords(outcome.why ?? "its search did not finish", WHY_WORDS)}.`,
  );
  return [
    ...atMost(fails, "new failure", "new failures"),
    ...atMost(fixed, "known failure now holds", "known failures now hold"),
    ...atMost(blind, "mutant holds", "mutants hold"),
    ...atMost(unsettled, "property not settled", "properties not settled"),
  ];
}

/**
 * The plain words for each property, once, in the order first found.
 *
 * @param outcomes - Every property's outcome.
 * @param kind - Which outcomes.
 * @param words - The plain words, by property.
 * @returns Each property's words, or its name when it has none.
 */
function plain(
  outcomes: ReadonlyArray<Outcome>,
  kind: OutcomeKind,
  words: Readonly<Record<string, string>>,
): Array<string> {
  return [
    ...new Set(
      outcomes
        .filter((outcome) => outcome.kind === kind)
        .map((outcome) => words[outcome.property] ?? outcome.property),
    ),
  ];
}

/**
 * Writes the summary of a run.
 *
 * @param outcomes - Every property's outcome.
 * @param facts - When the run ended, how long it took, and its RAM
 *   limit. Also whether a stop cut it short.
 * @param searches - Every search, as pan reported it.
 * @returns The summary's paragraphs, at most {@link MAX_WORDS} words.
 */
export function summaryOf(
  outcomes: ReadonlyArray<Outcome>,
  facts: RunFacts,
  searches: ReadonlyArray<SearchRecord> = [],
): ReadonlyArray<string> {
  const models = new Set(outcomes.map((outcome) => outcome.model));
  const properties = new Set(outcomes.map((o) => `${o.model}/${o.property}`));
  const runs = new Set(
    outcomes.filter((o) => o.mutant !== true).map((o) => `${o.model}/${o.run}`),
  );
  const took =
    facts.seconds < 60
      ? `${Math.round(facts.seconds)} s`
      : `${Math.round(facts.seconds / 60)} min`;
  const asExpected = outcomes.every(
    (o) =>
      o.kind === "holds" || o.kind === "knownFails" || o.kind === "mutantFails",
  );
  const head = [
    `SPIN run of ${facts.ended.toISOString().slice(0, 16)}Z: ` +
      `${count(outcomes.length, "check", "checks")} of ` +
      `${count(properties.size, "property", "properties")}, in ` +
      `${count(runs.size, "configuration", "configurations")} of ` +
      `${count(models.size, "model", "models")}, in ${took}, each search ` +
      `within ${Math.floor(facts.budgetMb / 1024)} GB of RAM.`,
    facts.stopped ? "The run was stopped before it finished." : "",
    asExpected ? "Everything is as expected." : "Something needs doing.",
    ...needs(outcomes),
  ]
    .filter((sentence) => sentence !== "")
    .join(" ");
  const failsSomewhere = new Set(
    outcomes
      .filter((o) => o.mutant !== true && o.kind !== "holds")
      .map((o) => o.property),
  );
  const holds = plain(
    outcomes.filter((o) => !failsSomewhere.has(o.property)),
    "holds",
    HOLDS,
  );
  const held = holds.length === 0 ? "" : `What holds: ${listOf(holds)}.`;
  const races = plain(outcomes, "knownFails", RACES);
  const tail = "Details: spec/README.md.";
  const mutants = mutantsInBrief(outcomes, searches);
  const figures = [searchesInFull(searches), searchesInBrief(searches)];
  for (let shown = races.length; shown >= 0; shown -= 1) {
    const more = races.length - shown;
    const known = [
      ...(races.length === 0 ? [] : ["The known races still show:"]),
      ...races.slice(0, shown),
      ...(more === 0
        ? []
        : [
            `${count(more, "more known race", "more known races")}: ` +
              `spec/README.md explains ${more === 1 ? "it" : "each"}.`,
          ]),
    ];
    for (const searched of figures) {
      const paragraphs = [head, held, searched, mutants, ...known, tail].filter(
        (p) => p !== "",
      );
      if (wordCount(paragraphs.join(" ")) <= MAX_WORDS) {
        return paragraphs;
      }
    }
  }
  /*- What needs doing is said first, and is the last to go. It is cut
      only when it alone would pass the limit. */
  const room = MAX_WORDS - wordCount(tail) - wordCount(CUT_SHORT);
  return [firstWords(head, room), tail];
}

/**
 * Wraps a paragraph at word boundaries.
 *
 * @param text - The paragraph.
 * @param width - The most characters on a line.
 * @returns Its lines.
 */
export function wrapped(text: string, width = 72): Array<string> {
  const lines: Array<string> = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line !== "" && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  if (line !== "") {
    lines.push(line);
  }
  return lines;
}
