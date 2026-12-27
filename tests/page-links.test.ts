/**
 * Tests of the page's links to other websites (`app/staking/ui/links.ts`):
 * to the block explorer, and to a page that a setting names whole.
 *
 * Which explorer the page links to is a setting, which the server
 * passes on with the two patterns of its addresses: one with
 * `{address}` and one with `{signature}`. The page puts an account's
 * address or a transaction's signature in its place, percent-encoded,
 * so that nothing in it can lead the link anywhere else. A link the
 * page makes is an https link, and nothing else.
 *
 * The explorer of most tests is made up. One test takes the shipped
 * explorer, read from the defaults alone, with no override of this
 * machine. Every address is a dummy one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addressPage,
  leadTo,
  showAddress,
  showTransaction,
  transactionPage,
} from "../app/staking/ui/links.ts";
import { loadExplorer } from "../lib/config/settings.ts";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { shipped } from "./helpers/config.ts";
import { pageInfo } from "./helpers/page-views.ts";

/** What the server told the page: a made-up explorer. */
const INFO = pageInfo();

/** A made-up signature, as long as a real one and of base58's letters. */
const SIGNATURE = "5".repeat(88);

/** Texts that would lead a link elsewhere if they were put in as they are. */
const HOSTILE: ReadonlyArray<string> = [
  "../../login",
  "x?next=https://evil.test/",
  "x#fragment",
  "@evil.test/",
  "//evil.test/",
  "a b\nc",
  "javascript:alert(1)",
  "%2e%2e%2f",
  "$&$'$`",
];

/**
 * Stands in for a link of the page: the three things the module sets.
 *
 * @returns The link, with nothing set.
 */
function blankLink(): HTMLAnchorElement {
  return { href: "", textContent: "", title: "" } as HTMLAnchorElement;
}

describe("addressPage", () => {
  test("puts the address where the explorer's pattern has {address}", () => {
    assert.equal(
      addressPage(INFO, dummyAddress(7)),
      `https://explorer.test/account/${dummyAddress(7)}`,
    );
  });

  test("takes the pattern from what the server told the page", () => {
    const info = pageInfo({
      explorer: {
        name: "Other Explorer",
        address: "https://other.test/a/{address}?cluster=test",
        transaction: "https://other.test/t/{signature}",
      },
    });
    assert.equal(
      addressPage(info, dummyAddress(7)),
      `https://other.test/a/${dummyAddress(7)}?cluster=test`,
    );
  });

  test("percent-encodes the address, so that it stays one part of the path", () => {
    assert.equal(
      addressPage(INFO, "a/b?c=d#e f"),
      "https://explorer.test/account/a%2Fb%3Fc%3Dd%23e%20f",
    );
  });

  test("leads to the explorer's account page whatever the address holds", () => {
    for (const text of HOSTILE) {
      const page = new URL(addressPage(INFO, text));
      assert.equal(page.origin, "https://explorer.test", text);
      assert.ok(page.pathname.startsWith("/account/"), text);
      assert.equal(page.pathname.split("/").length, 3, text);
      assert.equal(page.search, "", text);
      assert.equal(page.hash, "", text);
      assert.equal(decodeURIComponent(page.pathname.slice(9)), text);
    }
  });
});

describe("transactionPage", () => {
  test("puts the signature where the explorer's pattern has {signature}", () => {
    assert.equal(
      transactionPage(INFO, SIGNATURE),
      `https://explorer.test/tx/${SIGNATURE}`,
    );
  });

  test("percent-encodes the signature", () => {
    assert.equal(
      transactionPage(INFO, "a/b?c"),
      "https://explorer.test/tx/a%2Fb%3Fc",
    );
    for (const text of HOSTILE) {
      const page = new URL(transactionPage(INFO, text));
      assert.equal(page.origin, "https://explorer.test", text);
      assert.equal(page.pathname.split("/").length, 3, text);
      assert.equal(page.search + page.hash, "", text);
    }
  });
});

describe("the links to the shipped explorer", () => {
  test("are https links, and nothing else", () => {
    const explorer = loadExplorer(
      loadStakingSettings(shipped).network,
      shipped,
    );
    const info = pageInfo({ explorer });
    const pages = [
      addressPage(info, dummyAddress(7)),
      transactionPage(info, SIGNATURE),
      ...HOSTILE.map((text) => addressPage(info, text)),
      ...HOSTILE.map((text) => transactionPage(info, text)),
    ];
    for (const page of pages) {
      assert.equal(new URL(page).protocol, "https:", page);
      assert.equal(new URL(page).username + new URL(page).password, "", page);
    }
  });

  test("hold the address and the signature they were made for", () => {
    const explorer = loadExplorer(
      loadStakingSettings(shipped).network,
      shipped,
    );
    const info = pageInfo({ explorer });
    assert.ok(addressPage(info, dummyAddress(7)).includes(dummyAddress(7)));
    assert.ok(transactionPage(info, SIGNATURE).includes(SIGNATURE));
    assert.ok(!addressPage(info, dummyAddress(7)).includes("{"));
    assert.ok(!transactionPage(info, SIGNATURE).includes("{"));
  });
});

describe("showAddress", () => {
  test("makes a link lead to the account's page, shortened, with the whole address to point at", () => {
    const link = blankLink();
    showAddress(link, INFO, dummyAddress(7));
    assert.equal(link.href, `https://explorer.test/account/${dummyAddress(7)}`);
    assert.equal(link.textContent, "1111…1118");
    assert.equal(
      link.title,
      `${dummyAddress(7)}: opens on Test Explorer, in a new tab`,
    );
  });

  test("writes the whole address when asked to", () => {
    const link = blankLink();
    showAddress(link, INFO, dummyAddress(7), true);
    assert.equal(link.textContent, dummyAddress(7));
  });
});

describe("showTransaction", () => {
  test("makes a link lead to the transaction's page, shortened, and names the explorer", () => {
    const link = blankLink();
    showTransaction(link, INFO, SIGNATURE);
    assert.equal(link.href, `https://explorer.test/tx/${SIGNATURE}`);
    assert.equal(link.textContent, "5555…5555");
    assert.equal(
      link.title,
      `${SIGNATURE}: opens on Test Explorer, in a new tab`,
    );
  });
});

describe("leadTo", () => {
  test("makes a link without words lead to a page, and names it for a pointer and for a screen reader: what it is, and on which website", () => {
    const named = new Map<string, string>();
    const link = {
      ...blankLink(),
      setAttribute: (name: string, value: string) => {
        named.set(name, value);
      },
    } as HTMLAnchorElement;
    leadTo(link, INFO.liquidityPool);
    assert.equal(link.href, "https://market.test/pool");
    const name = "The Pool: opens on market.test, in a new tab";
    assert.equal(link.title, name);
    assert.deepEqual([...named], [["aria-label", name]]);
    assert.equal(link.textContent, "");
  });
});
