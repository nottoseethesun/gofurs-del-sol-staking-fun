/**
 * The mutants `npm run spec` checks. Each mutant shows whether its
 * model can see the race one design rule closes. A model's design rules
 * are each a `-D` flag. Each flag's default is the current design. A
 * mutant is the model with one rule switched off. It must break each
 * property that rule is there for. Each such property is searched
 * alone. The search stops at its first counterexample, in about a tenth
 * of a second. A mutant that breaks nothing means the model cannot see
 * the race its rule closes. One cause is a change that cut what the
 * race needs. So the model's pass proves nothing, and the gate fails.
 *
 * A mutant runs at the model's own sizes, unless smaller ones show its
 * race sooner.
 *
 * The models' rules, and the race each closes: each model's header, and
 * spec/README.md.
 *
 * @module
 */

/** A design rule switched off. */
export interface Mutant {
  /**
   * The flags: first the one that switches the rule off, such as
   * `-DONE_READ=0`. Then any other rule guarding the same race, when
   * either alone keeps it from showing. Then any flags that set smaller
   * sizes.
   */
  readonly flags: readonly [string, ...Array<string>];
  /** The properties it must break, each searched alone. */
  readonly breaks: ReadonlyArray<string>;
}

/**
 * The most RAM a mutant's search may use, in MB. Each used about 130 when
 * measured, on 2026-12-25: pan's hash table and its search stack.
 */
export const MUTANT_MEMORY_MB = 1_000;

/** Every model's mutants, by the model's name. */
export const MUTANTS = {
  transaction: [
    { flags: ["-DOPEN_CHECKS=0"], breaks: ["oneOnItsWay"] },
    {
      flags: ["-DREPLACES=0"],
      breaks: ["oneOnItsWay", "latestKnowsSending"],
    },
    {
      flags: ["-DSIGN_WAITING=0"],
      breaks: ["endedStays", "latestKnowsSending"],
    },
    {
      flags: ["-DDECLINE_WAITING=0"],
      breaks: ["declineSparesSent", "endedStays"],
    },
    { flags: ["-DSAME_ONCE=0"], breaks: ["oneFollower"] },
  ],
  cache: [
    { flags: ["-DONE_READ=0"], breaks: ["oneRead"] },
    {
      flags: ["-DAGES=0"],
      breaks: ["freshReadAfterAsk", "forgottenNotServed"],
    },
    { flags: ["-DKEEP_AGE=0"], breaks: ["forgottenNotServed"] },
    { flags: ["-DNEXT_AT_END=0"], breaks: ["freshReadAfterAsk"] },
    { flags: ["-DCLEAR_ON_FAIL=0"], breaks: ["failureForgotten"] },
    { flags: ["-DSTATE_FIRST=0"], breaks: ["settledWithItsFigures"] },
    { flags: ["-DFORGET_AT_SETTLE=0"], breaks: ["settledWithItsFigures"] },
  ],
  pages: [
    { flags: ["-DCOUNTED=0"], breaks: ["latestDrawn", "followsNewest"] },
    { flags: ["-DBUSY=0"], breaks: ["oneRequestPerClick"] },
    { flags: ["-DNEWER_ONLY=0"], breaks: ["txNeverOlder"] },
    { flags: ["-DWAIT_ONE_STEP=0"], breaks: ["noChangeMissed"] },
    { flags: ["-DASK_WITH_FOLLOW=0"], breaks: ["followsNewest"] },
    { flags: ["-DPOLL_BOUND=0"], breaks: ["followsNewest"] },
    { flags: ["-DOWN_ONLY=0"], breaks: ["oneAutomaticPrompt"] },
    { flags: ["-DEPOCH=0"], breaks: ["signsOwnWallet"] },
  ],
  "stored-history": [
    { flags: ["-DASKS_FIRST=0"], breaks: ["consentFirst"] },
    {
      flags: ["-DCHECK_AT_WRITE=0"],
      breaks: ["stoppedStays", "goneNotPutBack", "deletedIsGone"],
    },
    {
      flags: ["-DREAD_AT_WRITE=0"],
      breaks: ["newerStays", "goneNotPutBack"],
    },
    { flags: ["-DEMPTY_STOPS=0"], breaks: ["goneNotPutBack"] },
    { flags: ["-DHELD_ONLY=0"], breaks: ["stopNeedsDeletion"] },
    { flags: ["-DTAKES_BACK=0"], breaks: ["deletedIsGone"] },
    { flags: ["-DSTOP_ENDS=0"], breaks: ["stopNeedsDeletion"] },
  ],
  settings: [
    { flags: ["-DOVER_SAME=0"], breaks: ["otherTabStays"] },
    { flags: ["-DCLEAR_COUNTS=0"], breaks: ["clearedIsGone"] },
    { flags: ["-DTAKES_BACK=0"], breaks: ["clearedIsGone"] },
    { flags: ["-DLATEST_STORES=0"], breaks: ["laterMoveHolds"] },
    { flags: ["-DGOES_BACK=0"], breaks: ["failedGoesBack"] },
    { flags: ["-DREAD_WAITS=0"], breaks: ["changeAnswered"] },
    { flags: ["-DONE_WAITS=0"], breaks: ["changeAnswered"] },
    { flags: ["-DMAKES_NEXT=0"], breaks: ["changeAnswered"] },
    { flags: ["-DPER_REQUEST=0"], breaks: ["drawnAsSet"] },
    { flags: ["-DASKS_ANEW=0"], breaks: ["drawnAsSet"] },
    { flags: ["-DKEEPS_USED=0"], breaks: ["stopReachesAll"] },
    { flags: ["-DENDS_LET_GO=0"], breaks: ["stopReachesAll"] },
    { flags: ["-DSTOPS_LATER=0"], breaks: ["stopReachesAll"] },
    { flags: ["-DSIGN_RAISES=0"], breaks: ["preparedIsKnown"] },
    { flags: ["-DRAISES_ALL=0"], breaks: ["readSinceLanding"] },
    { flags: ["-DLANDING_SEEN=0"], breaks: ["readSinceLanding"] },
  ],
  "rpc-failover": [
    {
      flags: ["-DMOVE_WAITS=0"],
      breaks: ["oneDecision", "holdOnlyAllDown"],
    },
    {
      flags: ["-DRETURN_WAITS=0"],
      breaks: ["oneDecision", "holdOnlyAllDown"],
    },
    { flags: ["-DHOLD_WAITS=0"], breaks: ["holdStartsOver"] },
  ],
} as const satisfies Readonly<Record<string, ReadonlyArray<Mutant>>>;

/**
 * The properties no mutant breaks yet. No rule that guards them can be
 * switched off in its model. So the gate cannot tell whether a change
 * to the model hides those properties' races. Each comes off this list
 * once a mutant breaks it. Every property has a mutant today.
 */
export const WITHOUT_MUTANT = {} as const satisfies Readonly<
  Record<string, ReadonlyArray<string>>
>;
