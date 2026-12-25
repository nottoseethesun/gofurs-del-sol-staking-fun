/**
 * Tests of the plain-English summary of a run of `npm run spec`
 * (`scripts/spec/summary.ts`). They cover its first sentences: what was
 * checked, and whether everything is as expected. They cover what
 * needs doing, which comes first, at most ten of a kind named; what
 * holds; and each known race, explained once. The word limit has tests
 * of its own (`spec-summary-limit.test.ts`).
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  HOLDS,
  RACES,
  summaryOf,
  type Outcome,
} from "../scripts/spec/summary.ts";
import {
  CLOSING,
  FACTS,
  OPENING,
  TAIL,
  made,
  summaryText as text,
  wordsOf,
} from "./helpers/spec-summaries.ts";

describe("a summary's first sentences", () => {
  test("say what was checked, in how long, within how much RAM, and that all is as expected", () => {
    const paragraphs = summaryOf(
      [
        made("oneRead", "holds"),
        made("freshReadAfterAsk", "holds"),
        made("latestDrawn", "holds", { model: "pages" }),
      ],
      FACTS,
    );
    assert.deepEqual(paragraphs, [
      `${OPENING}3 checks of 3 properties, in 2 configurations of 2 ` +
        `models, ${CLOSING} Everything is as expected.`,
      `What holds: ${wordsOf(HOLDS, "oneRead")}; ` +
        `${wordsOf(HOLDS, "freshReadAfterAsk")}; and ` +
        `${wordsOf(HOLDS, "latestDrawn")}.`,
      TAIL,
    ]);
    assert.match(
      paragraphs[1] ?? "",
      /^What holds: one read of the chain runs at a time, however many ask; /,
    );
  });

  test("count one of each in the singular", () => {
    assert.match(
      text([made("oneRead", "holds")]),
      /: 1 check of 1 property, in 1 configuration of 1 model, in 10 min,/,
    );
  });

  test("count a property once for each model, and each configuration once", () => {
    const all = text([
      made("oneRead", "holds"),
      made("oneRead", "holds", { run: "three requests" }),
      made("oneRead", "holds", { model: "pages" }),
    ]);
    assert.match(
      all,
      /: 3 checks of 2 properties, in 3 configurations of 2 models,/,
    );
  });

  test("do not count a mutant as a configuration", () => {
    const all = text([
      made("oneRead", "holds"),
      made("oneRead", "mutantFails", { run: "-DONE_READ=0", mutant: true }),
    ]);
    assert.match(
      all,
      /: 2 checks of 1 property, in 1 configuration of 1 model,/,
    );
  });

  test("give a run of under a minute in seconds, and a longer one in minutes", () => {
    const took = (seconds: number): string =>
      / in (\d+ (?:s|min)), each search/.exec(
        text([made("oneRead", "holds")], { ...FACTS, seconds }),
      )?.[1] ?? "";
    assert.equal(took(1), "1 s");
    assert.equal(took(42.4), "42 s");
    assert.equal(took(59), "59 s");
    assert.equal(took(60), "1 min");
    assert.equal(took(593), "10 min");
    assert.equal(took(5_400), "90 min");
  });

  test("give the RAM limit in whole GB, rounded down", () => {
    const within = (budgetMb: number): string =>
      / each search within (\d+ GB) of RAM\./.exec(
        text([made("oneRead", "holds")], { ...FACTS, budgetMb }),
      )?.[1] ?? "";
    assert.equal(within(48 * 1024), "48 GB");
    assert.equal(within(8 * 1024 + 1023), "8 GB");
  });

  test("say when the run was stopped, before whether all is as expected", () => {
    const [head] = summaryOf([made("oneRead", "holds")], {
      ...FACTS,
      stopped: true,
    });
    assert.equal(
      head,
      `${OPENING}1 check of 1 property, in 1 configuration of 1 model, ` +
        `${CLOSING} The run was stopped before it finished. Everything is ` +
        "as expected.",
    );
  });

  test("count known failures that fail, and mutants that break what they must, as expected", () => {
    const all = text([
      made("oneRead", "knownFails"),
      made("failureForgotten", "mutantFails", {
        run: "-DCLEAR_ON_FAIL=0",
        mutant: true,
      }),
    ]);
    assert.match(all, /Everything is as expected\./);
    assert.doesNotMatch(all, /Something needs doing\./);
  });
});

describe("what holds", () => {
  test("is only what holds in every configuration checked", () => {
    const all = text([
      made("oneRead", "holds"),
      made("oneRead", "knownFails", { run: "three requests" }),
      made("failureForgotten", "holds"),
    ]);
    assert.ok(
      all.includes(`What holds: ${wordsOf(HOLDS, "failureForgotten")}.`),
    );
    assert.ok(!all.includes(wordsOf(HOLDS, "oneRead")));
  });

  test("names a property once, however many configurations it holds in", () => {
    const paragraphs = summaryOf(
      [
        made("oneRead", "holds"),
        made("oneRead", "holds", { run: "three requests" }),
        made("failureForgotten", "holds"),
      ],
      FACTS,
    );
    assert.equal(
      paragraphs[1],
      `What holds: ${wordsOf(HOLDS, "oneRead")}; and ` +
        `${wordsOf(HOLDS, "failureForgotten")}.`,
    );
  });

  test("still lists a property a mutant breaks, as it must", () => {
    const all = text([
      made("oneRead", "holds"),
      made("oneRead", "mutantFails", { run: "-DONE_READ=0", mutant: true }),
    ]);
    assert.ok(all.includes(`What holds: ${wordsOf(HOLDS, "oneRead")}.`));
  });

  test("names a property that has no plain words by its name", () => {
    assert.ok(text([made("novel", "holds")]).includes("What holds: novel."));
  });

  test("is left out when nothing holds", () => {
    const paragraphs = summaryOf([made("oneRead", "unsettled")], FACTS);
    assert.equal(paragraphs.length, 2);
    assert.equal(paragraphs[1], TAIL);
  });
});

describe("what needs doing", () => {
  test("comes first: the summary says so in place of all being as expected", () => {
    const [head] = summaryOf(
      [made("oneRead", "holds"), made("failureForgotten", "newFails")],
      FACTS,
    );
    assert.equal(
      head,
      `${OPENING}2 checks of 2 properties, in 1 configuration of 1 model, ` +
        `${CLOSING} Something needs doing. failureForgotten in cache ` +
        "(current design) FAILS, and is not a known failure. " +
        wordsOf(RACES, "failureForgotten"),
    );
  });

  test("a new failure is explained, and its trail named", () => {
    const [head = ""] = summaryOf(
      [
        made("oneRead", "newFails", {
          trail: "/tmp/gofurs-spec-cache-x/oneRead/cache.pml.trail",
        }),
      ],
      FACTS,
    );
    assert.ok(
      head.endsWith(
        "Something needs doing. oneRead in cache (current design) FAILS, " +
          "and is not a known failure. Two reads of the same thing ran at " +
          "once. The public rpc endpoints refuse such bursts. A request " +
          "that finds a read under way must wait for it, or for the one " +
          "after it. Its trail: " +
          "/tmp/gofurs-spec-cache-x/oneRead/cache.pml.trail.",
      ),
      head,
    );
  });

  test("a new failure of a property with no plain words is still named", () => {
    const [head = ""] = summaryOf([made("novel", "newFails")], FACTS);
    assert.ok(
      head.endsWith(
        "Something needs doing. novel in cache (current design) FAILS, and " +
          "is not a known failure.",
      ),
      head,
    );
  });

  test("a known failure that now holds is to come off the list", () => {
    const all = text([made("oneRead", "nowHolds", { run: "three requests" })]);
    assert.ok(
      all.includes(
        "Something needs doing. oneRead in cache (three requests) now " +
          "holds: take it off that configuration's known failures in " +
          "scripts/spec/runs.ts.",
      ),
      all,
    );
  });

  test("a mutant that passes is a rule nothing checks", () => {
    const all = text([
      made("oneRead", "mutantHolds", { run: "-DONE_READ=0", mutant: true }),
    ]);
    assert.ok(
      all.includes(
        "Something needs doing. oneRead in cache (-DONE_READ=0) holds, " +
          "though that switches off the rule it guards: the model no " +
          "longer sees the race the rule closes, so its passes prove " +
          "less. A change to the model cut what the race needs: undo it, " +
          "or ask the user.",
      ),
      all,
    );
  });

  test("a search that did not settle says why, or that it did not finish", () => {
    const all = text([
      made("oneRead", "unsettled", { why: "it ran out of memory" }),
      made("failureForgotten", "unsettled"),
    ]);
    assert.ok(
      all.includes(
        "Something needs doing. oneRead in cache (current design) is not " +
          "settled: it ran out of memory. failureForgotten in cache " +
          "(current design) is not settled: its search did not finish.",
      ),
      all,
    );
  });

  test("is ordered: new failures, known failures that hold, mutants that pass, then what is not settled", () => {
    const [head = ""] = summaryOf(
      [
        made("first", "unsettled", { why: "stopped" }),
        made("second", "mutantHolds", { run: "-DRULE=0", mutant: true }),
        made("third", "nowHolds"),
        made("fourth", "newFails"),
        made("oneRead", "holds"),
      ],
      FACTS,
    );
    const at = ["fourth in", "third in", "second in", "first in"].map((start) =>
      head.indexOf(start),
    );
    assert.ok(at.every((index) => index > 0));
    assert.deepEqual(
      at,
      [...at].sort((a, b) => a - b),
    );
  });
});

describe("at most ten of a kind are named", () => {
  /**
   * The sentence that counts what a summary of so many does not name.
   *
   * @param many - How many outcomes of the kind.
   * @param kind - The kind.
   * @returns The sentence, or nothing when each is named.
   */
  function rest(many: number, kind: Outcome["kind"]): string {
    const outcomes = Array.from({ length: many }, (_, n) =>
      made(`p${n}`, kind),
    );
    const all = text(outcomes);
    for (let n = 0; n < Math.min(many, 10); n += 1) {
      assert.ok(all.includes(`p${n} in cache (current design)`), `p${n}`);
    }
    assert.ok(!all.includes("p10 in cache"), "the eleventh is not named");
    return /\d+ more [a-z ]+: the log names (?:it|each)\./.exec(all)?.[0] ?? "";
  }

  test("ten are each named, and nothing is counted", () => {
    assert.equal(rest(10, "newFails"), "");
  });

  test("more new failures are counted", () => {
    assert.equal(rest(11, "newFails"), "1 more new failure: the log names it.");
    assert.equal(
      rest(30, "newFails"),
      "20 more new failures: the log names each.",
    );
  });

  test("more known failures that hold are counted", () => {
    assert.equal(
      rest(11, "nowHolds"),
      "1 more known failure now holds: the log names it.",
    );
    assert.equal(
      rest(12, "nowHolds"),
      "2 more known failures now hold: the log names each.",
    );
  });

  test("more mutants that pass are counted", () => {
    assert.equal(
      rest(11, "mutantHolds"),
      "1 more mutant holds: the log names it.",
    );
    assert.equal(
      rest(13, "mutantHolds"),
      "3 more mutants hold: the log names each.",
    );
  });

  test("more properties not settled are counted", () => {
    assert.equal(
      rest(11, "unsettled"),
      "1 more property not settled: the log names it.",
    );
    assert.equal(
      rest(15, "unsettled"),
      "5 more properties not settled: the log names each.",
    );
  });
});

describe("the known races", () => {
  test("are each explained, in a paragraph of its own, after what holds", () => {
    const paragraphs = summaryOf(
      [
        made("oneRead", "knownFails"),
        made("latestDrawn", "knownFails", { model: "pages" }),
        made("failureForgotten", "holds"),
      ],
      FACTS,
    );
    assert.deepEqual(paragraphs.slice(1), [
      `What holds: ${wordsOf(HOLDS, "failureForgotten")}.`,
      "The known races still show:",
      wordsOf(RACES, "oneRead"),
      wordsOf(RACES, "latestDrawn"),
      TAIL,
    ]);
    assert.match(paragraphs[0] ?? "", /Everything is as expected\.$/);
  });

  test("are explained once, however many configurations show them", () => {
    const paragraphs = summaryOf(
      [
        made("oneRead", "knownFails"),
        made("oneRead", "knownFails", { run: "three requests" }),
      ],
      FACTS,
    );
    assert.deepEqual(paragraphs.slice(1), [
      "The known races still show:",
      wordsOf(RACES, "oneRead"),
      TAIL,
    ]);
  });

  test("are named, when they have no plain words", () => {
    const paragraphs = summaryOf([made("novel", "knownFails")], FACTS);
    assert.deepEqual(paragraphs.slice(1), [
      "The known races still show:",
      "novel",
      TAIL,
    ]);
  });
});
