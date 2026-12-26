/**
 * Tests that the User Manual (`app/staking/ui/user-manual.html`)
 * holds together: its ids and the links to them, the link at its top
 * left, its Contents, its Frequently Asked Questions, its account of
 * the staking dynamics, its part on sending tokens to the reward
 * vaults, and its links to the rest of the project.
 *
 * What is sent to a wrong address is lost. So the reward vaults the
 * manual lists are held to those the pool's own account names, as the
 * chain held it (`tests/fixtures/mainnet-stake-pool.json`).
 *
 * The manual is read as text and never changed. `docs-help-topics.test.ts`
 * holds its help topics to the page that asks for them, and
 * `docs-accuracy-notice.test.ts` its notice on how far to rely on it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getTokenDecoder } from "@solana-program/token";
import { loadServerSettings } from "../lib/config/settings.ts";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { decodeStakePool, usedRewardPools } from "../lib/staking/layouts.ts";
import { shipped } from "./helpers/config.ts";
import {
  docsPathKind,
  docsRepositoryAddress,
  docsText,
} from "./helpers/docs-files.ts";
import { docsHeadings } from "./helpers/docs-markdown.ts";
import {
  classesOf,
  descendantsOf,
  partUnder,
  readMarkup,
  textOf,
  withId,
  type Markup,
  type MarkupElement,
} from "./helpers/page-markup.ts";
import {
  POOL_LABELS,
  poolAccount,
  poolFixture,
} from "./helpers/pool-fixture.ts";

/** The manual. */
const MANUAL = "app/staking/ui/user-manual.html";

/** The document on the contracts, which the manual sends readers to. */
const CONTRACTS = "docs/blockchain-contract-info.md";

/** A heading of any level. */
const HEADING = /^h[1-6]$/;

/** The headings the Contents lists, where they have an id. */
const LISTED = /^h[234]$/;

/** A link to a place in the manual, from the manual itself. */
const PLACE = /^(?:user-manual\.html)?#(.+)$/;

/**
 * Where a link to the top of a page leads. Browsers know it by this
 * name, with no element that has it as its id (the HTML Standard,
 * "top of the document").
 */
const TOP = "#top";

/** An address on this computer, with its port. */
const LOCAL_ADDRESS = /http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+/g;

/** The groups the questions are in, by the id of each one's heading. */
const FAQ_GROUPS: ReadonlyArray<string> = [
  "faq-staking",
  "faq-shares",
  "faq-rewards",
  "faq-fees",
  "faq-penalties",
  "faq-unstaking",
  "faq-control",
];

/** The parts of the account of the staking dynamics, by their ids. */
const DYNAMICS: ReadonlyArray<string> = [
  "staking-dynamics",
  "share-rate",
  "penalties",
  "fees-program",
  "fees-each-action",
];

/** The part on sending tokens to the reward vaults, by its id. */
const SENDING = "send-to-reward-vaults";

/**
 * Reads the manual.
 *
 * @returns Its elements.
 */
function manual(): Markup {
  return readMarkup(docsText(MANUAL));
}

/**
 * Finds the heading that carries an id.
 *
 * @param markup - The manual.
 * @param id - The id.
 * @returns The heading.
 */
function headingWith(markup: Markup, id: string): MarkupElement {
  const [found, ...more] = withId(markup, id);
  assert.ok(found, `the manual has no id "${id}"`);
  assert.equal(more.length, 0, `the manual has the id "${id}" twice`);
  assert.match(found.name, HEADING, `"${id}" is not on a heading`);
  return found;
}

/**
 * Finds the manual's Contents: the list of links under the heading
 * that says so.
 *
 * @param markup - The manual.
 * @returns The Contents' heading, and the element that holds its
 *   links.
 */
function contentsOf(markup: Markup): {
  heading: MarkupElement;
  list: MarkupElement;
} {
  const heading = markup.elements.find(
    (element) => HEADING.test(element.name) && textOf(element) === "Contents",
  );
  assert.ok(heading, 'the manual has no heading "Contents"');
  const list = markup.elements.find(
    (element) =>
      element.name === "nav" &&
      element.attributes.get("aria-labelledby") ===
        heading.attributes.get("id"),
  );
  assert.ok(list, "no list of links is labeled by the Contents' heading");
  return { heading, list };
}

/**
 * Lists an element's links.
 *
 * @param element - The element.
 * @returns Each link inside it, in order.
 */
function linksIn(element: MarkupElement): Array<MarkupElement> {
  return descendantsOf(element).filter((inner) => inner.name === "a");
}

/**
 * Reads where a link leads.
 *
 * @param link - The link.
 * @returns Its `href`; empty when it has none.
 */
function hrefOf(link: MarkupElement): string {
  return link.attributes.get("href") ?? "";
}

/**
 * Lists the headings under a heading: the questions of a group of
 * the Frequently Asked Questions, or the parts of a section.
 *
 * @param markup - The manual.
 * @param id - The id of the heading above them.
 * @returns Each deeper heading after it, in order, up to the next
 *   heading of its own level or above.
 */
function headingsUnder(markup: Markup, id: string): Array<MarkupElement> {
  const heading = headingWith(markup, id);
  const headings = markup.elements.filter((element) =>
    HEADING.test(element.name),
  );
  const under: Array<MarkupElement> = [];
  for (const next of headings.slice(headings.indexOf(heading) + 1)) {
    if (next.name <= heading.name) {
      break;
    }
    under.push(next);
  }
  return under;
}

/**
 * Reads which file of the project a link to GitHub names.
 *
 * @param link - The link.
 * @returns The file, from the repository's root; `null` when the link
 *   does not lead to a file of the project's repository on GitHub.
 */
function fileOnGitHub(link: MarkupElement): string | null {
  const files = `${docsRepositoryAddress()}/blob/`;
  if (!hrefOf(link).startsWith(files)) {
    return null;
  }
  const rest = hrefOf(link).slice(files.length).split(/[#?]/, 1)[0] ?? "";
  /*- The first part of the path is the branch. */
  return rest.split("/").slice(1).join("/");
}

describe("the User Manual's ids and links", () => {
  test("no id is written twice", () => {
    const seen = new Set<string>();
    const twice = manual()
      .elements.filter((element) => element.attributes.has("id"))
      .filter((element) => {
        const id = element.attributes.get("id") ?? "";
        const repeated = seen.has(id);
        seen.add(id);
        return repeated;
      })
      .map(
        (element) => `${element.attributes.get("id")} (line ${element.line})`,
      );
    assert.deepEqual(twice, []);
    assert.ok(seen.size > 0, "the manual has no id at all");
  });

  test("every link to a place in the manual names an id the manual has", () => {
    const markup = manual();
    const ids = new Set(
      markup.elements.flatMap((element) => element.attributes.get("id") ?? []),
    );
    const places = markup.elements
      .filter((element) => element.name === "a")
      .filter((link) => PLACE.test(hrefOf(link)) && hrefOf(link) !== TOP);
    const dangling = places
      .filter((link) => !ids.has(PLACE.exec(hrefOf(link))?.[1] ?? ""))
      .map((link) => `${hrefOf(link)} (line ${link.line})`);
    assert.deepEqual(dangling, []);
    assert.ok(places.length > 0, "the manual links to no place of its own");
  });

  test("the color wheel and the app's name, at top left, are one link to the very top of the manual", () => {
    const markup = manual();
    const links = markup.elements.filter(
      (element) => element.name === "a" && hrefOf(element) === TOP,
    );
    assert.equal(links.length, 1);
    const [link] = links;
    assert.ok(link);
    assert.deepEqual(
      descendantsOf(link)
        .flatMap(classesOf)
        .filter((name) => /^gofurs-brand-(?:mark|name)$/.test(name)),
      ["gofurs-brand-mark", "gofurs-brand-name"],
    );
    const header = markup.elements.find((element) => element.name === "header");
    assert.ok(header && descendantsOf(header).includes(link));
    /*- What a screen reader says of it: the name, and where it leads. */
    assert.equal(
      textOf(link),
      "Gofurs del Sol Staking Fun (to the top of this page)",
    );
    /*- An element of that id would take the link to itself instead. */
    assert.deepEqual(withId(markup, TOP.slice(1)), []);
  });
});

describe("the User Manual's Contents", () => {
  test("links every heading that has an id", () => {
    const markup = manual();
    const { heading, list } = contentsOf(markup);
    const linked = new Set(linksIn(list).map(hrefOf));
    const left = markup.elements
      .filter(
        (element) =>
          LISTED.test(element.name) &&
          element.attributes.has("id") &&
          element !== heading,
      )
      .filter((element) => !linked.has(`#${element.attributes.get("id")}`))
      .map(
        (element) =>
          `<${element.name} id="${element.attributes.get("id")}"> (line ${element.line})`,
      );
    assert.deepEqual(left, [], "headings the Contents does not link");
  });

  test("words each entry as the part it leads to", () => {
    const markup = manual();
    const reworded = linksIn(contentsOf(markup).list)
      .map((link) => {
        const [target] = withId(markup, hrefOf(link).slice(1));
        const title =
          target === undefined || HEADING.test(target.name)
            ? target
            : descendantsOf(target).find((inner) => HEADING.test(inner.name));
        return { link, title: title === undefined ? "" : textOf(title) };
      })
      .filter(({ link, title }) => textOf(link) !== title)
      .map(({ link, title }) => `"${textOf(link)}" leads to "${title}"`);
    assert.deepEqual(reworded, []);
  });
});

describe("the User Manual's Frequently Asked Questions", () => {
  test("are a section of their own, whose heading gives their short name too", () => {
    const heading = headingWith(manual(), "faq");
    assert.equal(heading.name, "h2");
    assert.equal(textOf(heading), "Frequently Asked Questions (FAQ)");
  });

  for (const group of FAQ_GROUPS) {
    test(`have the group ${group}, with at least one question`, () => {
      const markup = manual();
      const section = headingsUnder(markup, "faq");
      assert.ok(
        section.includes(headingWith(markup, group)),
        `${group} is not inside the section of the questions`,
      );
      const questions = headingsUnder(markup, group);
      assert.ok(questions.length > 0, `${group} has no question`);
      for (const question of questions) {
        const answer = partUnder(markup, question).map(textOf).join("");
        assert.notEqual(answer, "", `"${textOf(question)}" has no answer`);
      }
    });
  }

  test("answer first, under fees, that the only fees are the network's and the staking program's", () => {
    const markup = manual();
    const [first] = headingsUnder(markup, "faq-fees");
    assert.ok(first, "the group on fees has no question");
    assert.equal(first.attributes.get("id"), "faq-fees-all");
    const answer = partUnder(markup, first)
      .filter((element) => element.name === "p")
      .map(textOf);
    assert.match(answer[0] ?? "", /\bblockchain\b/);
    assert.match(answer[0] ?? "", /\bon-chain smart contract\b/);
    assert.ok(
      (answer[0] ?? "").includes("This front-end charges none."),
      `the answer opens: "${answer[0]}"`,
    );
  });
});

describe("the User Manual's account of the staking dynamics", () => {
  for (const id of DYNAMICS) {
    test(`has a heading with the id ${id}, and something under it`, () => {
      const markup = manual();
      const under = partUnder(markup, headingWith(markup, id));
      assert.notEqual(under.map(textOf).join(""), "");
    });
  }

  test("is in Staking Mechanics, with the share rate and the penalties, as the README says", () => {
    const markup = manual();
    const inside = headingsUnder(markup, "staking-mechanics");
    for (const id of ["staking-dynamics", "share-rate", "penalties"]) {
      assert.ok(
        inside.includes(headingWith(markup, id)),
        `"${id}" is not under Staking Mechanics`,
      );
    }
  });
});

/**
 * Reads the pool's reward vaults from its own account, as the chain
 * held it.
 *
 * @returns Each vault as a row of the manual's table has to give it, in
 *   the pool's order: its name, its token and its address.
 */
function rewardVaults(): Array<Array<string>> {
  const fixture = poolFixture();
  const { tokens } = loadStakingSettings(shipped);
  const pool = decodeStakePool(poolAccount(fixture, POOL_LABELS.pool).data);
  return usedRewardPools(pool).map(({ place }, at) => {
    const vault = fixture.all.find((one) => one.address === place.rewardVault);
    assert.ok(vault, `the fixture has no account ${place.rewardVault}`);
    const { mint } = getTokenDecoder().decode(vault.data);
    const token = tokens.get(mint);
    assert.ok(token, `the settings name no token ${mint}`);
    /*- SOL is the network's own coin. What a vault takes is the token. */
    const takes = token.symbol === "SOL" ? token.name : token.symbol;
    return [`Reward vault ${at + 1}`, takes, place.rewardVault];
  });
}

describe("the User Manual's part on sending tokens to the reward vaults", () => {
  test("is in Staking Mechanics, under its own title", () => {
    const markup = manual();
    const heading = headingWith(markup, SENDING);
    assert.ok(headingsUnder(markup, "staking-mechanics").includes(heading));
    assert.equal(
      textOf(heading),
      "Send Tokens to the Gofurs del Sol Reward Vaults",
    );
  });

  test("lists the reward vaults of the pool's own account, and gives no other address", () => {
    const markup = manual();
    const under = partUnder(markup, headingWith(markup, SENDING));
    const rows = under
      .filter((element) => element.name === "tr")
      .map((row) =>
        descendantsOf(row).filter((cell) => /^t[hd]$/.test(cell.name)),
      )
      .map((cells) => cells.map(textOf));
    assert.deepEqual(rows, [
      ["Reward vault", "Takes", "Address"],
      ...rewardVaults(),
    ]);
    assert.deepEqual(
      under.filter((element) => element.name === "code").map(textOf),
      rewardVaults().map((row) => row.at(-1)),
    );
  });

  test("says before the first address that it is no part of staking, that the sender loses the tokens, and that nothing is claimed of the addresses", () => {
    const markup = manual();
    const under = partUnder(markup, headingWith(markup, SENDING));
    const table = under.findIndex((element) => element.name === "table");
    const warnings = under
      .slice(0, table)
      .filter((element) => classesOf(element).includes("gofurs-callout"));
    const said = warnings.map(textOf).join(" ");
    assert.match(said, /not part of staking/);
    assert.match(said, /you lose the tokens you send/);
    assert.match(said, /to the pool's stakers, irrevocably/);
    assert.match(said, /no claim that these addresses are right/);
    assert.match(said, /or that they work as described/);
    assert.deepEqual(warnings.flatMap(linksIn).map(hrefOf), [
      "#rewards-and-sharing",
      "#accuracy",
    ]);
  });

  /** The words that lead to it, by the id of the heading they are under. */
  const LEADING: ReadonlyArray<readonly [string, string]> = [
    ["staking-dynamics", "the pool's reward vaults"],
    ["who-can-change-what", "Send tokens into a reward vault"],
    ["rewards-and-sharing", "Send Tokens to the Gofurs del Sol Reward Vaults"],
  ];

  for (const [id, words] of LEADING) {
    test(`is where "${words}" leads, under ${id}`, () => {
      const markup = manual();
      const links = partUnder(markup, headingWith(markup, id)).filter(
        (element) => hrefOf(element) === `#${SENDING}`,
      );
      assert.deepEqual(links.map(textOf), [words]);
    });
  }

  test("sends its reader to a part that says a reward cannot be taken back", () => {
    const markup = manual();
    const said = partUnder(markup, headingWith(markup, "rewards-and-sharing"))
      .filter((element) => element.name === "p")
      .map(textOf)
      .join(" ");
    assert.match(
      said,
      /Whoever sends tokens to a reward vault gives them to the stakers, irrevocably\./,
    );
    assert.match(said, /no step that returns them to the sender/);
  });
});

describe("the User Manual's links to the rest of the project", () => {
  test("it sends readers to the document on the contracts, in the project's repository on GitHub", () => {
    const links = manual().elements.filter(
      (element) => element.name === "a" && fileOnGitHub(element) === CONTRACTS,
    );
    assert.ok(links.length > 0, `the manual has no link to ${CONTRACTS}`);
    assert.equal(docsPathKind(CONTRACTS), "file");
  });

  test("a link to a file of the project on GitHub names one that is there", () => {
    const missing = manual()
      .elements.filter((element) => {
        const file = fileOnGitHub(element);
        return file !== null && docsPathKind(file) !== "file";
      })
      .map((link) => `${hrefOf(link)} (line ${link.line})`);
    assert.deepEqual(missing, []);
  });

  test("a link to a part of the README on GitHub names a heading the README has", () => {
    const readme = `${docsRepositoryAddress()}#`;
    const anchors = new Set(
      docsHeadings(docsText("README.md")).map((heading) => heading.anchor),
    );
    const links = manual().elements.filter((element) =>
      hrefOf(element).startsWith(readme),
    );
    const dangling = links
      .filter((link) => !anchors.has(hrefOf(link).slice(readme.length)))
      .map((link) => `${hrefOf(link)} (line ${link.line})`);
    assert.deepEqual(dangling, []);
  });

  test("the address it says the app opens at is the shipped one", () => {
    const { host, port } = loadServerSettings(shipped);
    const text = manual().roots.map(textOf).join(" ");
    const named = text.match(LOCAL_ADDRESS) ?? [];
    assert.ok(named.length > 0, "the manual names no address to open");
    for (const address of named) {
      assert.equal(address, `http://${host}:${port}`);
    }
  });
});
