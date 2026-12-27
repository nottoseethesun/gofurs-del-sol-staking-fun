/**
 * Tests for how the two stake timelines write a tooltip
 * (`tipWriter` of `app/staking/ui/timeline-chart.ts`).
 *
 * Chart.js asks for a tooltip part by part, and writes each part in
 * one color. A stake's amounts stand above the tooltip's body, and
 * what they are worth in US dollars is its body, since the values have
 * a color of their own. A theme whose every color is its own name lets
 * a test read which color that is.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { tipWriter } from "../app/staking/ui/timeline-chart.ts";
import { chartTheme } from "./helpers/timeline-theme.ts";

describe("tipWriter", () => {
  /** The tooltip of the mark at place 4 of set 2; no other has one. */
  const tip = {
    title: ["A stake", "Open, Locked"],
    amounts: ["Staked 2", "Earned 1"],
    worth: ["At today's prices, in $usd:", "Staked ≈ $4.00"],
    more: ["Staked On a day"],
  };
  const writer = tipWriter(chartTheme(), (item) =>
    item?.datasetIndex === 2 && item.dataIndex === 4 ? tip : null,
  );
  const mark = { datasetIndex: 2, dataIndex: 4 };

  test("each part of the tooltip has its lines: what it is, its amounts, their values, and the rest", () => {
    assert.deepEqual(writer.title([mark]), tip.title);
    assert.deepEqual(writer.beforeBody([mark]), tip.amounts);
    assert.deepEqual(writer.label(mark), tip.worth);
    assert.deepEqual(writer.footer([mark]), tip.more);
  });

  test("the values are written in the color of US dollars", () => {
    assert.equal(writer.labelTextColor(), "usd");
  });

  test("a mark there is nothing to say of, and a tooltip of no mark, have no lines", () => {
    const other = { datasetIndex: 0, dataIndex: 4 };
    assert.deepEqual(writer.title([other]), []);
    assert.deepEqual(writer.beforeBody([other]), []);
    assert.deepEqual(writer.label(other), []);
    assert.deepEqual(writer.footer([other]), []);
    assert.deepEqual(writer.title([]), []);
    assert.deepEqual(writer.footer([]), []);
  });
});
