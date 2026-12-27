/**
 * Tests of the document on the blockchain contracts
 * (`docs/blockchain-contract-info.md`): how long it is, that it names
 * the staking program, the stake pool and the token's mint by the
 * addresses the shipped settings hold, and the pool's vaults by those
 * the pool's own account names, that it says how far to rely on it,
 * and that its table of contents is there.
 *
 * The addresses are read from `config/defaults/staking.json` and from
 * the pool as the chain held it, never typed here. Nothing is written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { decodeStakePool, usedRewardPools } from "../lib/staking/layouts.ts";
import { shipped } from "./helpers/config.ts";
import {
  CONTENTS_HEADING,
  docsContents,
  docsHeadings,
  docsRows,
  docsWordCount,
} from "./helpers/docs-markdown.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The document. */
const DOCUMENT = "docs/blockchain-contract-info.md";

/** The fewest words the project's owner wants it to have. */
const FEWEST_WORDS = 1_000;

/** The most words the project's owner wants it to have. */
const MOST_WORDS = 5_000;

/**
 * Finds the addresses the document's tables give under one name.
 *
 * @param text - The document.
 * @param label - The first cell of the rows to read.
 * @returns Every text those rows write as code, in their other cells.
 */
function addressesOf(text: string, label: string): Array<string> {
  const rows = docsRows(text).filter((cells) => cells[0] === label);
  assert.ok(rows.length > 0, `no row of a table is named "${label}"`);
  return rows
    .flatMap((cells) => cells.slice(1))
    .flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)])
    .map((match) => String(match[1]));
}

describe("the document on the blockchain contracts", () => {
  test("is between 1,000 and 5,000 words long", () => {
    const words = docsWordCount(repositoryText(DOCUMENT));
    assert.ok(
      words >= FEWEST_WORDS && words <= MOST_WORDS,
      `it has ${words} words`,
    );
  });

  test("names the staking program by the address in the shipped settings", () => {
    const { program } = loadStakingSettings(shipped);
    assert.deepEqual(
      addressesOf(repositoryText(DOCUMENT), "SPL Token Staking"),
      [program],
    );
  });

  test("names the stake pool by the address in the shipped settings", () => {
    const { stakePool } = loadStakingSettings(shipped);
    assert.deepEqual(addressesOf(repositoryText(DOCUMENT), "Stake pool"), [
      stakePool,
    ]);
  });

  test("names the staked token's mint by the address in the shipped settings", () => {
    const { mint, tokens } = loadStakingSettings(shipped);
    const symbol = tokens.get(mint)?.symbol;
    assert.ok(symbol, "the shipped settings give the mint no symbol");
    assert.deepEqual(addressesOf(repositoryText(DOCUMENT), `${symbol} mint`), [
      mint,
    ]);
  });

  test("names the pool's vaults by the addresses in the pool's own account", () => {
    const pool = decodeStakePool(
      poolAccount(poolFixture(), POOL_LABELS.pool).data,
    );
    const text = repositoryText(DOCUMENT);
    assert.deepEqual(addressesOf(text, "Stake vault"), [pool.vault]);
    assert.deepEqual(
      ["GOFURS reward vault", "SOL reward vault"].flatMap((label) =>
        addressesOf(text, label),
      ),
      usedRewardPools(pool).map(({ place }) => place.rewardVault),
    );
  });

  test("says in its opening that it is not audited and may be wrong", () => {
    const text = repositoryText(DOCUMENT);
    const first = docsHeadings(text).find((one) => one.level === 2);
    assert.ok(first, "the document has no section");
    const opening = text
      .split("\n")
      .slice(0, first.line - 1)
      .join(" ");
    assert.match(opening, /\bnot\s+been\s+audited\b/);
    assert.match(opening, /\baccuracy\s+cannot\s+be\s+guaranteed\b/);
  });

  test("has a table of contents that lists every section", () => {
    const text = repositoryText(DOCUMENT);
    const listed = (docsContents(text) ?? []).map((entry) => entry.anchor);
    const unlisted = docsHeadings(text)
      .filter((one) => one.level === 2 && !listed.includes(one.anchor))
      .map((one) => one.text);
    assert.deepEqual(unlisted, [CONTENTS_HEADING]);
  });
});
