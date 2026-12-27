/**
 * The bar chart that scrolls sideways: how wide it is, which of its bars
 * are named, on which side of a bar its tooltip stands, and what its note
 * says.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BAR_CHARTS, noteOf } from "../app/staking/ui/chart-bars.ts";
import { endFor, namedBars, viewsOf } from "../app/staking/ui/chart-scroll.ts";

/** How many bars show at a time, in these tests. */
const IN_VIEW = 24;

describe("viewsOf", () => {
  test("bars that all fit are as wide as the figure", () => {
    assert.equal(viewsOf(0, IN_VIEW), 1);
    assert.equal(viewsOf(5, IN_VIEW), 1);
    assert.equal(viewsOf(24, IN_VIEW), 1);
  });

  test("more bars than fit are as much wider", () => {
    assert.equal(viewsOf(30, IN_VIEW), 1.25);
    assert.equal(viewsOf(48, IN_VIEW), 2);
  });
});

describe("namedBars", () => {
  test("bars with room for their names are all named", () => {
    /*- 50 pixels for each bar, and a name needs 45. */
    assert.deepEqual(namedBars(5, IN_VIEW, 250), [0, 1, 2, 3, 4]);
  });

  test("bars with less room are named every so many, from the first", () => {
    /*- 20 pixels for each: three bars have room for one name. */
    assert.deepEqual(namedBars(10, IN_VIEW, 200), [0, 3, 6, 9]);
  });

  test("the first bar in view at the chart's end is named, however many bars there are", () => {
    for (const count of [30, 31, 32, 33, 34]) {
      for (const each of [17, 20, 28]) {
        const named = namedBars(count, IN_VIEW, count * each);
        assert.ok(named.includes(count - IN_VIEW), `${count} bars of ${each}`);
        const gaps = named.slice(1).map((at, n) => at - (named[n] ?? at));
        assert.equal(new Set(gaps).size, 1, "all as far apart");
        assert.ok((gaps[0] ?? 0) * each >= 45, "with room for a name");
      }
    }
  });

  test("a chart with no bar, or no width yet, names none that is not there", () => {
    assert.deepEqual(namedBars(0, IN_VIEW, 400), []);
    assert.deepEqual(namedBars(0, IN_VIEW, 0), []);
    assert.deepEqual(namedBars(5, IN_VIEW, 0), [0]);
  });
});

describe("endFor", () => {
  test("a tooltip stands on the side of its bar that has more room in view", () => {
    /*- What shows of the chart runs from 140 to 540 pixels of it. */
    assert.equal(endFor(150, 140, 540), "left");
    assert.equal(endFor(340, 140, 540), "left");
    assert.equal(endFor(341, 140, 540), "right");
    assert.equal(endFor(530, 140, 540), "right");
  });
});

describe("noteOf", () => {
  test("only the chart of the months stakes were made in scrolls: two years show at a time", () => {
    const scrolling = BAR_CHARTS.filter((spec) => spec.inView !== null);
    assert.deepEqual(
      scrolling.map((spec) => [spec.key, spec.inView?.bars]),
      [["chart-deposits", 24]],
    );
  });

  test("a note says how to see the rest once there are more bars than show", () => {
    const spec = BAR_CHARTS.find((one) => one.key === "chart-deposits");
    assert.ok(spec !== undefined);
    assert.equal(noteOf(spec, 24), spec.note);
    assert.equal(
      noteOf(spec, 25),
      `${spec.note} Two years show at a time: scroll sideways for more.`,
    );
  });

  test("the note of a chart that shows all its bars stays as it is", () => {
    const spec = BAR_CHARTS.find((one) => one.key === "chart-unlocks");
    assert.ok(spec !== undefined);
    assert.equal(noteOf(spec, 40), spec.note);
  });
});
