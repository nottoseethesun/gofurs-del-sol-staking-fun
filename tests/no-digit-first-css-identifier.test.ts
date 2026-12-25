/**
 * Tests of the main lint pass's own rule,
 * `gofurs-del-sol/no-digit-first-css-identifier`
 * (`scripts/eslint-rules/no-digit-first-css-identifier.ts`): no page
 * code names a class or an id that starts with a digit. ESLint's own
 * `RuleTester` runs the rule alone over lines of TypeScript. Each test
 * gives lines the rule passes, and lines it refuses with the name each
 * report carries. That the main pass turns the rule on is tested in
 * `lint-config.test.ts`.
 *
 * @module
 */
import { describe, test } from "node:test";
import { noDigitFirstCssIdentifier } from "../scripts/eslint-rules/no-digit-first-css-identifier.ts";
import {
  holdReports,
  holdRule,
  type NamingRule,
} from "./helpers/scripts-rule-tester.ts";

/** The rule, as the main pass names it. */
const RULE: NamingRule = {
  name: "gofurs-del-sol/no-digit-first-css-identifier",
  rule: noDigitFirstCssIdentifier,
  messageId: "digitFirst",
};

describe("gofurs-del-sol/no-digit-first-css-identifier", () => {
  test("refuses a class that starts with a digit in each call on a class list", () => {
    holdRule(RULE, {
      passes: [
        'row.classList.add("gofurs-a9");',
        'row.classList.remove("gofurs-a9");',
        'row.classList.toggle("gofurs-a9");',
        'row.classList.contains("gofurs-a9");',
        'row.classList.replace("gofurs-a9", "gofurs-b");',
      ],
      refuses: {
        'row.classList.add("9a");': ["9a"],
        'row.classList.remove("9a");': ["9a"],
        'row.classList.toggle("9a");': ["9a"],
        'row.classList.contains("9a");': ["9a"],
        'row.classList.replace("9a", "gofurs-b");': ["9a"],
        'row?.classList.add("9a");': ["9a"],
        'row["classList"]["add"]("9a");': ["9a"],
      },
    });
  });

  test("reads every class a class list call is handed", () => {
    holdRule(RULE, {
      passes: [
        'row.classList.add("gofurs-a", "gofurs-b", "gofurs-9");',
        'row.classList.toggle("gofurs-open", count > 9);',
      ],
      refuses: {
        'row.classList.add("gofurs-a", "9b", "7c");': ["9b", "7c"],
        'row.classList.replace("gofurs-a", "9b");': ["9b"],
        'row.classList.toggle("9a", row.open);': ["9a"],
        'row.classList.add(...names, "9a");': ["9a"],
      },
    });
  });

  test("reads each class in a list of classes", () => {
    holdRule(RULE, {
      passes: [
        'row.className = "gofurs-a gofurs-9";',
        'row.className = "";',
        'row.className = "   ";',
        'row.setAttribute("class", "gofurs-a gofurs-b");',
        'page.getElementsByClassName("gofurs-a");',
      ],
      refuses: {
        'row.className = "gofurs-a 9b";': ["9b"],
        'row.className = "9a gofurs-b 7c";': ["9a", "7c"],
        'row.className += " 9a";': ["9a"],
        'row.setAttribute("class", "gofurs-a 9b");': ["9b"],
        'page.getElementsByClassName("9a");': ["9a"],
        'page.getElementsByClassName("gofurs-a 9b");': ["9b"],
      },
    });
  });

  test("refuses an id that starts with a digit", () => {
    holdRule(RULE, {
      passes: [
        'row.id = "a9";',
        'row.setAttribute("id", "gofurs-9");',
        'document.getElementById("stake-form");',
      ],
      refuses: {
        'row.id = "9a";': ["9a"],
        'row["id"] = "9a";': ["9a"],
        'this.id = "9a";': ["9a"],
        'row.setAttribute("id", "9a");': ["9a"],
        'document.getElementById("9a");': ["9a"],
      },
    });
  });

  test("refuses a selector that names such a class or id, in each call that reads one", () => {
    holdRule(RULE, {
      passes: [
        'page.querySelector(".gofurs-a9 > #a9");',
        'page.querySelectorAll("button");',
        'row.closest(".gofurs-row");',
        'row.matches("#a9");',
      ],
      refuses: {
        'row.querySelector(".9a");': [".9a"],
        'row.querySelectorAll(".9a");': [".9a"],
        'row.closest(".9a");': [".9a"],
        'row.matches(".9a");': [".9a"],
        'page.querySelector("#9a");': ["#9a"],
        'page.querySelector("tr > td.9a-b span");': [".9a-b"],
        'page.querySelector("button:not(.9a)");': [".9a"],
        'page["querySelector"](".9b");': [".9b"],
        'page?.querySelector(".9c");': [".9c"],
        'page.querySelector?.(".9d");': [".9d"],
      },
    });
  });

  test("names the first such class or id of a selector, once", () => {
    holdRule(RULE, {
      passes: ['page.querySelector(".gofurs-a, .gofurs-b");'],
      refuses: {
        'page.querySelector(".9a, .7b");': [".9a"],
        'page.querySelector(".gofurs-a, #7b");': ["#7b"],
      },
    });
  });

  test("refuses a selector's escape for a digit too, at any length", () => {
    holdRule(RULE, {
      /*- `\391` is one character, a Greek letter, and `\3a` a colon. */
      passes: [
        String.raw`page.querySelector(".\\391");`,
        String.raw`page.querySelector(".\\3a b");`,
      ],
      refuses: {
        [String.raw`page.querySelector(".\\39 a");`]: [String.raw`.\39`],
        [String.raw`page.querySelector(".\\0039 a");`]: [String.raw`.\0039`],
        [String.raw`page.querySelector(".\\00039 a");`]: [String.raw`.\00039`],
        [String.raw`page.querySelector("#\\000039a");`]: [
          String.raw`#\000039a`,
        ],
      },
    });
  });

  test("counts a hyphen then a digit as a digit", () => {
    holdRule(RULE, {
      passes: ['row.classList.add("-a9");', 'page.querySelector(".-a9");'],
      refuses: {
        'row.classList.add("-9a");': ["-9a"],
        'row.id = "-9";': ["-9"],
        'page.querySelector(".-9a");': [".-9a"],
      },
    });
  });

  test("reads a template literal's written parts", () => {
    holdRule(RULE, {
      /*- What follows a `${…}` carries on a name, unless a space parts them. */
      passes: [
        "row.classList.add(`gofurs-${count}9`);",
        "row.classList.add(`${prefix}9a`);",
        "page.querySelector(`.${prefix}9a`);",
        "row.id = `gofurs-${count}`;",
      ],
      refuses: {
        "row.classList.add(`9a-${kind}`);": ["9a-"],
        "row.className = `gofurs-a ${kind} 9b`;": ["9b"],
        "page.querySelector(`.9a-${kind}`);": [".9a-"],
        "page.querySelector(`#${id} .9a`);": [".9a"],
      },
    });
  });

  test("follows a value through a choice, a default, a join and a cast", () => {
    holdRule(RULE, {
      passes: [
        'row.className = "gofurs-a" + "9";',
        'row.id = open ? "gofurs-a" : "gofurs-b";',
        'row.id = name ?? "gofurs-a";',
        "row.id = source?.name;",
        "row.id = left - right;",
      ],
      refuses: {
        'row.classList.add(open ? "9a" : "gofurs-b");': ["9a"],
        'row.classList.add(open ? "gofurs-a" : "9b");': ["9b"],
        'row.id = open ? "9a" : "7b";': ["9a", "7b"],
        'row.id = name ?? "9a";': ["9a"],
        'row.id = name || "9a";': ["9a"],
        'row.id = "9a" + kind;': ["9a"],
        'row.className = kind + " 9a";': ["9a"],
        'row.id = ("9a" as string);': ["9a"],
        'row.id = ("9a" satisfies string);': ["9a"],
        'row.id = <string>"9a";': ["9a"],
        'row.id = (name ?? "9a") as string;': ["9a"],
      },
    });
  });

  test("passes a digit in a selector that names no class and no id", () => {
    holdRule(RULE, {
      passes: [
        'page.querySelector("[data-app=\\"1.5\\"]");',
        "page.querySelector(\"[href='#1']\");",
        'page.querySelector("a[href$=\\".9\\"]");',
        'page.querySelector("li:nth-child(2n+1)");',
        'page.querySelector("h2, h3");',
      ],
      refuses: {},
    });
  });

  test("passes another object's call, and another attribute or property", () => {
    holdRule(RULE, {
      passes: [
        'seen.add("9a");',
        'names.remove("9a");',
        'add("9a");',
        'querySelector(".9a");',
        'row.setAttribute("data-count", "9");',
        'row.setAttribute(name, "9a");',
        "row.setAttribute();",
        'row.title = "9 left";',
        'row.textContent = "9";',
        'row.dataset.id = "9";',
        'id = "9a";',
        "({ id: row.id } = source);",
      ],
      refuses: {},
    });
  });

  test("does not read a name worked out as the program runs", () => {
    holdRule(RULE, {
      passes: [
        "row.classList.add(name);",
        "row.classList.add(...names);",
        'row.classList[method]("9a");',
        "row.id = String(count);",
        'row[key] = "9a";',
        "page.querySelector(selectorFor(kind));",
      ],
      refuses: {},
    });
  });

  test("says what it refused, why, and where", () => {
    const message = (name: string): string =>
      `Do not name a class or an id that starts with a digit ("${name}"). ` +
      "A selector names it only with an escape, and throws without one. " +
      "Start it with a letter.";
    holdReports(RULE, 'row.classList.add("9a");', [
      { message: message("9a"), line: 1, column: 19 },
    ]);
    holdReports(RULE, 'const row = cell;\nrow.id =\n  "7b";', [
      { message: message("7b"), line: 3, column: 3 },
    ]);
    holdReports(RULE, 'row.classList.add("9a", "gofurs-b", "7c");', [
      { message: message("9a"), line: 1, column: 19 },
      { message: message("7c"), line: 1, column: 37 },
    ]);
  });
});
