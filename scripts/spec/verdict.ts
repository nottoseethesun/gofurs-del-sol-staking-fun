/**
 * `npm run spec` checks the app's SPIN models with pan, the verifier
 * SPIN builds. This module reads what a SPIN model declares, and joins
 * its claims into one. It also reads what a search found.
 *
 * Each property is a claim in the model, `ltl <name> { <formula> }`, on
 * one line. It is checked by a search of its own: `pan -N <name>`. The
 * claims expected to hold are also joined into one, {@link GATE_CLAIM}.
 * So a single search checks them all. Each search of a configuration
 * walks the same states. A claim that fails stops its search early.
 *
 * pan ends its report with `errors: <n>`. An error means the property
 * fails. The search stops there, so its report also says
 * `Search not completed`. No error proves the property only when the
 * search finished. A search that ran out of memory says
 * `reached -DMEMLIM bound`. One cut off by its depth limit says
 * `max search depth too small`.
 *
 * A report also gives the search's size. That is the states it stored,
 * the depth it reached, and the RAM it used. The report also says
 * whether partial order reduction was on. That reduction skips orders
 * of steps that end in the same state.
 *
 * Every verifier here is built without cycle checks (`-DSAFETY`). That
 * settles a claim only when the claim is an invariant. An invariant is
 * `[] p`: always p, with no other temporal operator. Its breach is a
 * state, which a search without cycle checks finds. A claim such as
 * `<> p`, eventually p, needs cycles checked. So `npm run spec` refuses
 * it as unsettled.
 *
 * A property is proved only when a finished search of an invariant
 * finds no error.
 *
 * @module
 */

/** How one property's search ended. */
export type Verdict =
  | { readonly kind: "holds"; readonly states: number }
  | { readonly kind: "fails"; readonly states: number }
  | {
      readonly kind: "unfinished";
      readonly states: number;
      readonly why: string;
    };

/** A claim a model declares. */
export interface Claim {
  readonly name: string;
  /** Its LTL formula, as written between the braces. */
  readonly formula: string;
}

/** What pan says of a search's size. */
export interface Measures {
  /** The states it stored. */
  readonly states: number;
  /** The most steps it went down one path. */
  readonly depth: number;
  /** The RAM it used, in MB. */
  readonly memoryMb: number;
  /** Whether partial order reduction was on. */
  readonly reduced: boolean;
  /** Its warnings, but {@link EXPECTED_WARNING} and the one a stop gives. */
  readonly warnings: ReadonlyArray<string>;
}

/**
 * The warning every search here gives. It says the search's claim has
 * accept labels. Only a search with cycle checks verifies those fully.
 * Every claim `npm run spec` searches is an invariant
 * ({@link isInvariant}). A search without cycle checks settles an
 * invariant. So this warning changes nothing.
 */
export const EXPECTED_WARNING =
  "warning: never claim + accept labels requires -a flag to fully verify";

/** The warning a search that stopped early gives, which its verdict covers. */
const STOPPED_WARNING = "Warning: Search not completed";

/**
 * A temporal operator: eventually, always, until, weak until, release
 * or next.
 */
const TEMPORAL = /<>|\[\]|\b[UWVX]\b/;

/** The name of the claim that joins those expected to hold. */
export const GATE_CLAIM = "allExpectedToHold";

/** A claim's declaration, on a line of its own. */
const CLAIM = /^ltl\s+(\w+)\s*\{(.*)\}\s*$/gm;

/**
 * Lists the claims a model declares.
 *
 * @param model - The model's text.
 * @returns Each claim, in the order declared.
 */
export function claimsOf(model: string): ReadonlyArray<Claim> {
  return [...model.matchAll(CLAIM)].flatMap((match) =>
    match[1] === undefined || match[2] === undefined
      ? []
      : [{ name: match[1], formula: match[2].trim() }],
  );
}

/**
 * Lists the properties a model declares.
 *
 * @param model - The model's text.
 * @returns Each claim's name, in the order declared.
 */
export function propertiesOf(model: string): ReadonlyArray<string> {
  return claimsOf(model).map((claim) => claim.name);
}

/**
 * Whether a claim is an invariant: `[] p`, with no temporal operator in
 * p. Only such a claim is settled by a search without cycle checks.
 *
 * @param claim - The claim.
 * @returns Whether it is one.
 */
export function isInvariant(claim: Claim): boolean {
  const body = /^\[\]\s*(.+)$/.exec(claim.formula)?.[1];
  return body !== undefined && !TEMPORAL.test(body);
}

/**
 * Joins claims into one claim, {@link GATE_CLAIM}, that holds when each
 * of them does. Claims that each say "always" join under one "always",
 * which keeps the search's automaton small.
 *
 * @param claims - The claims.
 * @returns The joined claim's declaration, on one line.
 */
export function joinedClaim(claims: ReadonlyArray<Claim>): string {
  const always = /^\[\]\s*(.+)$/;
  const parts = claims.map((claim) => always.exec(claim.formula)?.[1]);
  const formula = parts.every((part) => part !== undefined)
    ? `[] (${parts.map((part) => `(${part})`).join(" && ")})`
    : claims.map((claim) => `(${claim.formula})`).join(" && ");
  return `ltl ${GATE_CLAIM} { ${formula} }`;
}

/**
 * Reads the number of states a search stored.
 *
 * @param report - pan's report.
 * @returns The states, or 0 when the report gives none.
 */
function statesIn(report: string): number {
  const stored = /^\s*([\d.e+]+) states, stored/m.exec(report)?.[1];
  return stored === undefined ? 0 : Math.round(Number(stored));
}

/**
 * Reads a search's size from pan's report.
 *
 * @param report - What pan wrote.
 * @returns Its states, depth and RAM, and whether partial order
 *   reduction was on. Also any warning but the expected ones.
 */
export function measuresOf(report: string): Measures {
  const memory = /^\s*([\d.]+)\s+total actual memory usage/m.exec(report);
  return {
    states: statesIn(report),
    depth: Number(/depth reached (\d+)/.exec(report)?.[1] ?? 0),
    memoryMb: Number(memory?.[1] ?? 0),
    reduced: /^\s*\+ Partial Order Reduction/m.test(report),
    warnings: report
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          /^warning\b/i.test(line) &&
          line !== EXPECTED_WARNING &&
          line !== STOPPED_WARNING,
      ),
  };
}

/**
 * Reads a search's verdict from pan's report.
 *
 * @param report - What pan wrote, its progress lines and its summary.
 * @returns Whether the property holds, fails, or was not settled.
 */
export function verdictOf(report: string): Verdict {
  const states = statesIn(report);
  const errors = /errors: (\d+)/.exec(report)?.[1];
  if (errors === undefined) {
    return { kind: "unfinished", states, why: "pan reported no result" };
  }
  if (Number(errors) > 0) {
    return { kind: "fails", states };
  }
  if (report.includes("reached -DMEMLIM bound")) {
    return { kind: "unfinished", states, why: "it ran out of memory" };
  }
  if (report.includes("max search depth too small")) {
    return { kind: "unfinished", states, why: "it reached its depth limit" };
  }
  if (report.includes("Search not completed")) {
    return { kind: "unfinished", states, why: "the search did not finish" };
  }
  return { kind: "holds", states };
}
