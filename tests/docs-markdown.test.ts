/**
 * Tests that the repository's Markdown documents hold together: a
 * document of more than one section has a table of contents, a
 * user-facing document's table of contents lists its headings as they
 * are, and every link to a file, a heading or a published page of the
 * project names one that is there.
 *
 * The documents are found by walking the repository's folders, so a
 * new document is held to the same rules as the rest. Nothing is
 * written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { posix } from "node:path";
import { describe, test } from "node:test";
import { SITE_FILES } from "../scripts/build-pages-site/site.ts";
import {
  docsFilesEverywhere,
  docsPathKind,
  docsRepositoryAddress,
  docsSiteAddress,
} from "./helpers/docs-files.ts";
import {
  CONTENTS_HEADING,
  docsContents,
  docsHeadings,
  docsLinks,
  type DocsLink,
} from "./helpers/docs-markdown.ts";
import { readMarkup } from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The folder the pages of the published site are written in. */
const UI = "app/staking/ui";

/** The folder of the notes kept for Claude, which no user reads. */
const CLAUDE_NOTES = "docs/claude/";

/** A link that leaves the repository: it begins with a scheme. */
const ELSEWHERE = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Lists every Markdown document of the repository.
 *
 * @returns Each document's path, from the repository's root.
 */
function documents(): Array<string> {
  return docsFilesEverywhere(".md");
}

/**
 * Says whether the project's rule for a table of contents names a
 * document: the READMEs, and the documents under `docs/` that are not
 * notes for Claude.
 *
 * @param file - The document.
 * @returns Whether a person who uses the project reads it.
 */
function isUserFacing(file: string): boolean {
  return (
    posix.basename(file) === "README.md" ||
    (file.startsWith("docs/") && !file.startsWith(CLAUDE_NOTES))
  );
}

/**
 * Writes a heading as a table of contents would list it.
 *
 * @param depth - How deep it is nested, from 0.
 * @param text - Its text.
 * @param anchor - Its anchor.
 * @returns The entry, indented as it is nested.
 */
function entry(depth: number, text: string, anchor: string): string {
  return `${"  ".repeat(depth)}[${text}](#${anchor})`;
}

/**
 * Lists a document's links that stay inside the repository.
 *
 * @param file - The document.
 * @returns Each such link, with the file it names, from the
 *   repository's root, and the heading it names there, if any. A link
 *   to a heading of the document itself names the document.
 */
function localLinks(
  file: string,
): Array<{ link: DocsLink; path: string; anchor: string }> {
  return docsLinks(repositoryText(file))
    .filter((link) => !ELSEWHERE.test(link.target))
    .map((link) => {
      const [target = "", anchor = ""] = link.target.split("#", 2);
      const path = target.split("?", 1)[0] ?? "";
      return {
        link,
        path:
          path === ""
            ? file
            : posix.normalize(posix.join(posix.dirname(file), path)),
        anchor,
      };
    });
}

/**
 * Collects the ids of one of the project's pages.
 *
 * @param page - The page's file, in the folder of the pages.
 * @returns Every id the page holds.
 */
function idsOf(page: string): Set<string> {
  const markup = readMarkup(repositoryText(`${UI}/${page}`));
  return new Set(
    markup.elements.flatMap((element) => element.attributes.get("id") ?? []),
  );
}

describe("the repository's Markdown documents", () => {
  test("the walk finds the README and the documents under docs/", () => {
    const found = documents();
    assert.ok(found.includes("README.md"), "README.md was not found");
    assert.ok(
      found.some((file) => file.startsWith("docs/")),
      "no document under docs/ was found",
    );
    assert.equal(
      found.some((file) => file.split("/").includes("node_modules")),
      false,
      "the walk went into node_modules",
    );
  });

  test("a document with more than one section has a table of contents", () => {
    const lacking = documents().filter((file) => {
      const text = repositoryText(file);
      const sections = docsHeadings(text).filter(
        (heading) => heading.level === 2 && heading.text !== CONTENTS_HEADING,
      );
      return sections.length > 1 && docsContents(text) === null;
    });
    assert.deepEqual(
      lacking,
      [],
      `no "## ${CONTENTS_HEADING}" in a document of several sections`,
    );
  });
});

describe("a user-facing document's table of contents", () => {
  test("lists each ## and ### heading as a link to its anchor, nested as the headings are", () => {
    const checked: Array<string> = [];
    for (const file of documents().filter(isUserFacing)) {
      const text = repositoryText(file);
      const contents = docsContents(text);
      if (contents === null) {
        continue;
      }
      checked.push(file);
      const wanted = docsHeadings(text)
        .filter(
          (heading) =>
            (heading.level === 2 || heading.level === 3) &&
            heading.text !== CONTENTS_HEADING,
        )
        .map((heading) =>
          entry(heading.level - 2, heading.text, heading.anchor),
        );
      const listed = contents
        .filter((one) => one.depth < 2)
        .map((one) => entry(one.depth, one.text, one.anchor));
      assert.deepEqual(listed, wanted, `${file}: its table of contents`);
    }
    assert.ok(checked.includes("README.md"), "the README was not checked");
  });

  test("lists nothing that is not a heading of the document", () => {
    for (const file of documents().filter(isUserFacing)) {
      const text = repositoryText(file);
      const headings = new Set(
        docsHeadings(text)
          .filter((heading) => heading.level >= 2)
          .map((heading) =>
            entry(heading.level - 2, heading.text, heading.anchor),
          ),
      );
      const strays = (docsContents(text) ?? [])
        .map((one) => entry(one.depth, one.text, one.anchor))
        .filter((listed) => !headings.has(listed));
      assert.deepEqual(strays, [], `${file}: entries that match no heading`);
    }
  });
});

describe("a Markdown document's links", () => {
  test("a link to a file of the repository names one that is there", () => {
    const missing = documents().flatMap((file) =>
      localLinks(file)
        .filter(
          ({ path }) => path.startsWith("..") || docsPathKind(path) === null,
        )
        .map(({ link }) => `${file}:${link.line} ${link.target}`),
    );
    assert.deepEqual(missing, [], "links to files that are not there");
  });

  test("a link to a heading names a heading the document has", () => {
    const anchors = new Map<string, Set<string>>();
    const anchorsOf = (path: string): Set<string> => {
      const known =
        anchors.get(path) ??
        new Set(
          docsHeadings(repositoryText(path)).map((heading) => heading.anchor),
        );
      anchors.set(path, known);
      return known;
    };
    const missing = documents().flatMap((file) =>
      localLinks(file)
        .filter(
          ({ path, anchor }) =>
            anchor !== "" &&
            path.endsWith(".md") &&
            docsPathKind(path) === "file" &&
            !anchorsOf(path).has(anchor),
        )
        .map(({ link }) => `${file}:${link.line} ${link.target}`),
    );
    assert.deepEqual(missing, [], "links to headings that are not there");
  });

  test("a link to the published site names a page and a place it has", () => {
    const site = docsSiteAddress();
    const found: Array<string> = [];
    const broken: Array<string> = [];
    for (const file of documents()) {
      for (const link of docsLinks(repositoryText(file))) {
        if (!link.target.startsWith(site)) {
          continue;
        }
        found.push(link.target);
        const [named = "", place = ""] = link.target
          .slice(site.length)
          .split("#", 2);
        const page = SITE_FILES.find(
          (one) => one.to === (named === "" ? "index.html" : named),
        );
        if (
          page === undefined ||
          (place !== "" && !idsOf(page.from).has(place))
        ) {
          broken.push(`${file}:${link.line} ${link.target}`);
        }
      }
    }
    assert.deepEqual(broken, [], "links the published site cannot serve");
    assert.ok(found.length > 0, `no document links to ${site}`);
  });

  test("a link to a file of the project on GitHub names one that is there", () => {
    const files = `${docsRepositoryAddress()}/blob/`;
    const missing = documents().flatMap((file) =>
      docsLinks(repositoryText(file))
        .filter((link) => link.target.startsWith(files))
        .filter((link) => {
          const rest = link.target.slice(files.length).split(/[#?]/, 1)[0];
          /*- The first part of the path is the branch. */
          const path = (rest ?? "").split("/").slice(1).join("/");
          return docsPathKind(path) !== "file";
        })
        .map((link) => `${file}:${link.line} ${link.target}`),
    );
    assert.deepEqual(missing, [], "links to files GitHub does not hold");
  });
});
