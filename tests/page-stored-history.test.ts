/**
 * Tests of the markup and the manual of what the browser stores: the
 * notice Safari shows before anything is stored, the Stored History
 * dialog with the Settings item that opens it, the User Manual's
 * account of them, and what the security reference states of it.
 *
 * The page's code only finds these elements. What they are is written
 * in the markup: a notice that nothing but its one button closes, a
 * dialog whose three figures each have a label, and a button that
 * deletes without closing the dialog. The manual explains each of
 * them in one help topic, a trouble and a question, and quotes the
 * page's two notices word for word. Nothing here can open a dialog,
 * for there is no browser. So these tests read the page as the build
 * puts it together, the manual, and the code's own words as text, and
 * hold the one against the other.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { KEPT_KEY } from "../app/staking/ui/kept-past.ts";
import { SETTINGS_KEY } from "../app/staking/ui/local-settings.ts";
import { COIN_LOGO, STAKING_LOGO } from "../app/staking/ui/token-logos.ts";
import { loadHistorySettings } from "../lib/config/feature-settings.ts";
import { regionOf } from "../scripts/build-page/assemble.ts";
import { shipped } from "./helpers/config.ts";
import { PAGE_FOLDER, pageBuiltText } from "./helpers/page-built.ts";
import {
  classesOf,
  descendantsOf,
  elementsIn,
  partUnder,
  readMarkup,
  textOf,
  theElement,
  type Markup,
  type MarkupElement,
} from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The User Manual, from the repository's root. */
const MANUAL = `${PAGE_FOLDER}/user-manual.html`;

/** The help topic the notice and the dialog both open. */
const TOPIC = "stored-history";

/** The id of the notice Safari shows. */
const NOTICE = "gofurs-storage-notice";

/** The id of the Stored History dialog. */
const DIALOG = "gofurs-kept";

/** The id of the Settings item that opens the dialog. */
const OPENER = "gofurs-open-kept";

/** A block comment, where a call may be written as an example. */
const COMMENT = /\/\*[\s\S]*?\*\//g;

/** A look-up by an id that is written out in full. */
const LOOKUP = /\bbyId\(\s*"([^"]+)"/g;

/** A text between double quotes, in the page's code. */
const QUOTED = /"([^"\\]*)"/g;

/**
 * Reads the app's page as the browser gets it.
 *
 * @returns Its elements.
 */
function appPage(): Markup {
  return readMarkup(pageBuiltText());
}

/**
 * Reads the User Manual.
 *
 * @returns Its elements.
 */
function manual(): Markup {
  return readMarkup(repositoryText(MANUAL));
}

/**
 * Lists the elements of one kind inside an element.
 *
 * @param element - The element.
 * @param name - The tag's name.
 * @returns Each such element it holds, at any depth.
 */
function inside(element: MarkupElement, name: string): Array<MarkupElement> {
  return descendantsOf(element).filter((held) => held.name === name);
}

/**
 * Lists the circle-i buttons inside an element, by the topic each
 * opens.
 *
 * @param element - The element.
 * @returns The topic of each.
 */
function circlesIn(element: MarkupElement): Array<string | undefined> {
  return inside(element, "button")
    .filter((button) => classesOf(button).includes("gofurs-info"))
    .map((button) => button.attributes.get("data-help"));
}

/**
 * Finds the heading a dialog is labeled by.
 *
 * @param dialog - The dialog.
 * @returns The heading inside it that its `aria-labelledby` names.
 */
function headingOf(dialog: MarkupElement): MarkupElement {
  const id = dialog.attributes.get("aria-labelledby") ?? "";
  const heading = descendantsOf(dialog).find(
    (element) => element.attributes.get("id") === id,
  );
  assert.ok(heading, `the dialog holds no element with the id "${id}"`);
  assert.match(heading.name, /^h[1-6]$/);
  return heading;
}

/**
 * Finds the forms that close a dialog when one of their buttons is
 * pressed.
 *
 * @param dialog - The dialog.
 * @returns Each form inside it with `method="dialog"`.
 */
function closingForms(dialog: MarkupElement): Array<MarkupElement> {
  return inside(dialog, "form").filter(
    (form) => form.attributes.get("method") === "dialog",
  );
}

/**
 * Reads a file of the page's code, without its comments.
 *
 * @param name - The file's name, in the page's folder.
 * @returns Its text.
 */
function codeOf(name: string): string {
  return repositoryText(`${PAGE_FOLDER}/${name}`).replace(COMMENT, "");
}

/**
 * Reads a sentence the page's code holds as a constant, written as
 * quoted texts joined by `+`.
 *
 * @param code - The code.
 * @param name - The constant's name.
 * @returns The sentence.
 */
function sentenceIn(code: string, name: string): string {
  const from = code.indexOf(`const ${name} =`);
  assert.notEqual(from, -1, `the code has no constant ${name}`);
  const to = code.indexOf('";', from);
  assert.notEqual(to, -1, `the constant ${name} does not end in a text`);
  const written = code.slice(from, to + 1);
  assert.ok(!written.includes("\\"), `${name} is written with an escape`);
  return [...written.matchAll(QUOTED)].map(([, text]) => text).join("");
}

/**
 * Finds the manual's help topic on the stored history.
 *
 * @returns The topic, read from the manual's region of help topics.
 */
function topic(): MarkupElement {
  const region = regionOf(repositoryText(MANUAL), "help-topics", MANUAL);
  const topics = readMarkup(region).elements.filter(
    (element) => element.attributes.get("data-help") === TOPIC,
  );
  assert.equal(topics.length, 1, "the region holds the topic once");
  const [found] = topics;
  assert.ok(found);
  return found;
}

/**
 * Lists the entries that stand under one entry of the manual's
 * Contents.
 *
 * @param markup - The manual.
 * @param href - The link of the entry they stand under.
 * @returns The link of each entry in the list that entry holds.
 */
function entriesUnder(markup: Markup, href: string): Array<string> {
  const contents = markup.elements.find(
    (element) =>
      element.name === "nav" &&
      element.attributes.get("aria-labelledby") === "contents",
  );
  assert.ok(contents, "the manual has no Contents");
  const linkOf = (item: MarkupElement): string =>
    elementsIn(item)
      .find((child) => child.name === "a")
      ?.attributes.get("href") ?? "";
  const entry = inside(contents, "li").find((item) => linkOf(item) === href);
  assert.ok(entry, `the Contents have no entry for ${href}`);
  return elementsIn(entry)
    .filter((child) => child.name === "ul" || child.name === "ol")
    .flatMap(elementsIn)
    .map(linkOf);
}

describe("the notice Safari shows before anything is stored", () => {
  test("is a dialog that neither the Escape key nor a click beside it closes", () => {
    const notice = theElement(appPage(), NOTICE);
    assert.equal(notice.name, "dialog");
    assert.equal(notice.attributes.get("closedby"), "none");
  });

  test("is labeled by its own heading", () => {
    const heading = headingOf(theElement(appPage(), NOTICE));
    assert.notEqual(textOf(heading), "");
  });

  test("holds one button beside its circle-i, in the form that closes it, and the button says to go on", () => {
    const notice = theElement(appPage(), NOTICE);
    const buttons = inside(notice, "button").filter(
      (button) => !classesOf(button).includes("gofurs-info"),
    );
    assert.equal(buttons.length, 1);
    const [button] = buttons;
    assert.ok(button);
    assert.equal(button.attributes.get("type"), "submit");
    assert.equal(button.attributes.get("value"), "continue");
    assert.equal(textOf(button), "Continue");
    const forms = closingForms(notice);
    assert.equal(forms.length, 1);
    assert.deepEqual(
      forms.flatMap((form) => inside(form, "button")),
      [button],
    );
  });

  test("gives, by its button, the value the page's code waits for", () => {
    const [button] = closingForms(theElement(appPage(), NOTICE)).flatMap(
      (form) => inside(form, "button"),
    );
    const waited = /\bconst CONTINUE = "([^"]*)";/.exec(
      codeOf("storage-notice.ts"),
    )?.[1];
    assert.equal(waited, "continue");
    assert.equal(button?.attributes.get("value"), waited);
  });

  test("is opened and closed by no other element of the page", () => {
    const naming = appPage().elements.filter(
      (element) => element.attributes.get("commandfor") === NOTICE,
    );
    assert.deepEqual(naming, []);
  });

  test("says what will be stored, and what to do when that is not wanted", () => {
    assert.deepEqual(inside(theElement(appPage(), NOTICE), "p").map(textOf), [
      "For faster loading, this web app will store historical blockchain data and the tokens' logos in this browser's local storage. It will also store there what you set in its Settings menu.",
      "This web app will store the tokens' logos, and what you set in its Settings menu, in this browser's local storage.",
      "If that is not desired, click the “Close” button on this web browser tab or window now.",
      "Nothing is stored until you choose Continue. What is stored never holds a wallet's private key or a seed phrase.",
    ]);
  });

  test("shows at first the words of an app that stores the history, and has those of one that is set not to", () => {
    const page = appPage();
    const hidden = ["history", "no-history"].map((name) =>
      classesOf(theElement(page, `${NOTICE}-${name}`)).includes(
        "gofurs-hidden",
      ),
    );
    assert.deepEqual(hidden, [false, true]);
    assert.match(
      codeOf("storage-notice.ts"),
      /setVisible\(line\("history"\), storesHistory\);\s*setVisible\(line\("no-history"\), !storesHistory\);/,
    );
  });

  test("has one circle-i, which opens the help topic on the stored history", () => {
    assert.deepEqual(circlesIn(theElement(appPage(), NOTICE)), [TOPIC]);
  });
});

describe("the Stored History dialog", () => {
  test("is a dialog labeled by its heading, which says what the Settings item says", () => {
    const page = appPage();
    const dialog = theElement(page, DIALOG);
    assert.equal(dialog.name, "dialog");
    assert.equal(textOf(headingOf(dialog)), "Stored History");
    assert.equal(textOf(theElement(page, OPENER)), "Stored History");
  });

  test("holds every element the page's code looks up for it", () => {
    const page = appPage();
    const dialog = theElement(page, DIALOG);
    const ids = [...codeOf("kept-dialog.ts").matchAll(LOOKUP)].map(
      ([, id]) => id ?? "",
    );
    assert.ok(ids.includes(DIALOG), "the code's look-ups were not read");
    assert.ok(ids.includes(OPENER), "the code's look-ups were not read");
    const parts = [dialog, ...descendantsOf(dialog)];
    for (const id of new Set(ids)) {
      const element = theElement(page, id);
      assert.equal(
        parts.includes(element),
        id !== OPENER,
        `"${id}" stands ${id === OPENER ? "inside" : "outside"} the dialog`,
      );
    }
  });

  test("labels each figure the code writes, as the help topic names it", () => {
    const dialog = theElement(appPage(), DIALOG);
    const labels = new Map(
      inside(dialog, "dd").map((figure) => {
        const pair = inside(dialog, "div").find((held) =>
          elementsIn(held).includes(figure),
        );
        const [label] = pair === undefined ? [] : inside(pair, "dt");
        return [
          figure.attributes.get("id"),
          label === undefined ? "" : textOf(label),
        ];
      }),
    );
    assert.deepEqual(
      [...labels],
      [
        ["gofurs-kept-pool", "The Pool's History"],
        ["gofurs-kept-wallets", "Wallets' Past Stakes"],
        ["gofurs-kept-space", "Space Used"],
      ],
    );
    assert.deepEqual(inside(topic(), "dt").map(textOf), [...labels.values()]);
  });

  test("has a button that deletes without closing the dialog, so that the dialog can say what happened", () => {
    const forget = theElement(appPage(), "gofurs-kept-forget");
    assert.equal(forget.name, "button");
    assert.equal(forget.attributes.get("type"), "button");
    assert.equal(textOf(forget), "Delete Stored History");
  });

  test("has a button that closes it", () => {
    const closing = closingForms(theElement(appPage(), DIALOG))
      .flatMap((form) => inside(form, "button"))
      .filter((button) => button.attributes.get("type") === "submit");
    assert.deepEqual(closing.map(textOf), ["Close"]);
  });

  test("has one circle-i, which opens the help topic on the stored history", () => {
    assert.deepEqual(circlesIn(theElement(appPage(), DIALOG)), [TOPIC]);
  });
});

describe("the Settings menu", () => {
  test("has the item Stored History, a button that submits nothing", () => {
    const page = appPage();
    const opener = theElement(page, OPENER);
    assert.equal(opener.name, "button");
    assert.equal(opener.attributes.get("type"), "button");
    assert.ok(
      descendantsOf(theElement(page, "gofurs-settings-menu")).includes(opener),
      "the item stands outside the Settings menu",
    );
  });

  test("has the items and the group of choices the manual lists for it, in the manual's order", () => {
    const page = appPage();
    /*- A group's choices are made as the page runs. Its title, which
        names the group, stands in the markup. */
    const items = descendantsOf(
      theElement(page, "gofurs-settings-menu"),
    ).flatMap((element) => {
      if (classesOf(element).includes("gofurs-menu-item")) {
        return [element];
      }
      const title = element.attributes.get("aria-labelledby");
      return element.attributes.get("role") === "group" && title !== undefined
        ? [theElement(page, title)]
        : [];
    });
    const guide = manual();
    const listed = partUnder(guide, theElement(guide, "using-settings")).filter(
      (element) => element.name === "dt",
    );
    assert.ok(listed.map(textOf).includes("Stored History"));
    assert.deepEqual(items.map(textOf), listed.map(textOf));
  });
});

describe("the User Manual on the stored history", () => {
  test("has the help topic in its region of help topics, titled as the dialog", () => {
    const found = topic();
    assert.equal(found.name, "section");
    assert.equal(found.attributes.get("id"), "help-stored-history");
    assert.deepEqual(inside(found, "h3").map(textOf), ["Stored History"]);
  });

  test("names in the topic each button of the notice and of the dialog by what it says", () => {
    const found = topic();
    const page = appPage();
    const [goOn] = closingForms(theElement(page, NOTICE)).flatMap((form) =>
      inside(form, "button"),
    );
    assert.match(textOf(found), /\bSafari\b/);
    assert.ok(goOn, "the notice has no button");
    assert.ok(textOf(found).includes(textOf(goOn)));
    assert.ok(
      inside(found, "strong")
        .map(textOf)
        .includes(textOf(theElement(page, "gofurs-kept-forget"))),
    );
  });

  test("lists the topic, the trouble and the question in its Contents, each among those of its kind", () => {
    const guide = manual();
    const places: ReadonlyArray<readonly [string, string]> = [
      ["#explained", "#help-stored-history"],
      ["#troubleshooting", "#trouble-stored"],
      ["#faq-control", "#faq-control-stored"],
    ];
    for (const [kind, entry] of places) {
      const entries = entriesUnder(guide, kind);
      assert.ok(
        entries.includes(entry),
        `the Contents list ${entry} nowhere under ${kind}`,
      );
    }
  });

  test("has the trouble under Troubleshooting, and leads from it to the topic and back", () => {
    const guide = manual();
    const trouble = theElement(guide, "trouble-stored");
    assert.equal(trouble.name, "h3");
    const headings = guide.elements.filter(({ name }) => name === "h2");
    const before = headings.filter(
      (heading) =>
        guide.elements.indexOf(heading) < guide.elements.indexOf(trouble),
    );
    assert.equal(before.at(-1)?.attributes.get("id"), "troubleshooting");
    const links = partUnder(guide, trouble)
      .filter((element) => element.name === "a")
      .map((link) => link.attributes.get("href"));
    assert.ok(links.includes("#help-stored-history"));
    const back = inside(topic(), "a").map((link) =>
      link.attributes.get("href"),
    );
    assert.ok(back.includes("user-manual.html#trouble-stored"));
  });

  test("answers the question among those on control and safety, and leads to the topic", () => {
    const guide = manual();
    const question = theElement(guide, "faq-control-stored");
    assert.equal(question.name, "h4");
    assert.equal(
      textOf(question),
      "Does the app store anything in my browser?",
    );
    const groups = guide.elements.filter(({ name }) => name === "h3");
    const before = groups.filter(
      (group) =>
        guide.elements.indexOf(group) < guide.elements.indexOf(question),
    );
    assert.equal(before.at(-1)?.attributes.get("id"), "faq-control");
    const answer = partUnder(guide, question);
    assert.ok(answer.some((element) => element.name === "p"));
    const links = answer
      .filter((element) => element.name === "a")
      .map((link) => link.attributes.get("href"));
    assert.ok(links.includes("#help-stored-history"));
  });

  test("quotes the app's two notices of a write that did not go well, word for word", () => {
    const code = codeOf("main.ts");
    const guide = manual();
    const quoted = partUnder(guide, theElement(guide, "trouble-stored"))
      .filter((element) => element.name === "strong")
      .map(textOf);
    for (const name of ["STORAGE_FULL", "STORAGE_REFUSED"]) {
      const sentence = sentenceIn(code, name);
      assert.ok(sentence.length > 40, `${name} was not read: "${sentence}"`);
      assert.ok(
        quoted.includes(`The app says: "${sentence}"`),
        `the manual's trouble does not quote ${name}: "${sentence}"`,
      );
    }
  });

  test("states the shipped limits as history.json has them", () => {
    const { wallets, characters } = loadHistorySettings(shipped).browser;
    const text = textOf(topic());
    const stated = [
      /As shipped, the ([\d,]+) wallets connected most recently are stored/,
      /As shipped it may take ([\d,]+) \(/,
    ].map((sentence) => sentence.exec(text)?.[1]);
    assert.deepEqual(stated, [
      wallets.toLocaleString("en-US"),
      characters.toLocaleString("en-US"),
    ]);
  });

  test("names the two limits as the shipped history.json names them", () => {
    const file = "history.json";
    const settings = JSON.parse(shipped("defaults", file) ?? "{}") as {
      readonly browser?: Readonly<Record<string, unknown>>;
    };
    const limits = Object.keys(settings.browser ?? {});
    assert.equal(limits.length, 2, `${file} has ${limits.join(", ")}`);
    const named = inside(topic(), "code").map(textOf);
    for (const name of [file, "browser", ...limits]) {
      assert.ok(named.includes(name), `the topic does not name ${name}`);
    }
  });
});

describe("the security reference on the browser's storage", () => {
  /**
   * Reads the reference's section on the browser's storage.
   *
   * @returns Its text, with each run of white space as one space.
   */
  function section(): string {
    const text = repositoryText("docs/security.md");
    const from = text.indexOf("\n## The Browser's Storage\n");
    assert.notEqual(from, -1, "the reference has no such section");
    const to = text.indexOf("\n## ", from + 1);
    return text.slice(from, to === -1 ? undefined : to).replace(/\s+/g, " ");
  }

  test("names the key of each value the page keeps", () => {
    const named = [...section().matchAll(/under the key `([^`]+)`/g)].map(
      ([, key]) => key,
    );
    assert.deepEqual(named, [
      SETTINGS_KEY,
      KEPT_KEY,
      COIN_LOGO.key,
      STAKING_LOGO.key,
    ]);
  });

  test("states the shipped limits as history.json has them", () => {
    const { wallets, characters } = loadHistorySettings(shipped).browser;
    const text = section();
    const stated = [
      /, ([\d,]+) as shipped \(`browser\.wallets`\)/,
      /`browser\.characters` characters, ([\d,]+) as shipped/,
    ].map((sentence) => sentence.exec(text)?.[1]);
    assert.deepEqual(stated, [
      wallets.toLocaleString("en-US"),
      characters.toLocaleString("en-US"),
    ]);
  });
});
