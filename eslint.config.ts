/*-
 * ESLint v9 flat configuration for Gofurs del Sol Staking.
 *
 * Limits:
 *   - complexity ≤ 17  (cyclomatic complexity per function)
 *   - max-lines ≤ 500  (non-comment, non-blank lines of code per file)
 *   - max-len 80       (with sensible ignores)
 *
 * Bans, each with the message that says what to do instead:
 *   - Math.random() (use crypto-grade randomness).
 *   - fetch in page code. Page code sends no request itself, a read
 *     included. Every call goes through one place, lib/ui/api.ts, which
 *     sets the action header.
 *   - The HTML-string sinks, which NO_HTML_SINKS names. A page clones
 *     its rows from templates (lib/ui/template.ts), and fills them
 *     with textContent. So no page has an HTML string to inject,
 *     static or not.
 *   - import(). Every import stands at the top of its file.
 *   - Assigning to window. A module exports what others use.
 *
 * This project's own rule, for page code:
 *   - gofurs-del-sol/no-digit-first-css-identifier. No class or id
 *     starts with a digit. Stylelint and html-validate hold the
 *     stylesheets and the pages to the same.
 *
 * TypeScript, beside `tsc --strict` (`npm run typecheck`):
 *   - @typescript-eslint/no-explicit-any (no `any`)
 *   - @typescript-eslint/array-type: "generic" (Array<T>, never T[])
 *   - @typescript-eslint/no-non-null-assertion (no `x!`: guard instead;
 *     tsc takes an assertion at its word)
 *   - no-restricted-imports: kit's RPC factories, and the packages that
 *     build RPCs and transports. They are imported only in the rpc
 *     decider's two files (RPC_DECIDER_FILES). So every rpc call fails
 *     over, is paced, and waits out a hold.
 *
 * The security pass has a config of its own (eslint-security.config.ts).
 */

import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import prettierConfig from "eslint-config-prettier";
import nPlugin from "eslint-plugin-n";
import type { Linter } from "eslint";
import { noDigitFirstCssIdentifier } from "./scripts/eslint-rules/no-digit-first-css-identifier.ts";

/** A `no-restricted-syntax` entry: what is banned, and what to do instead. */
interface Restriction {
  readonly selector: string;
  readonly message: string;
}

const NO_WINDOW_ASSIGNMENT: Restriction = {
  selector:
    'AssignmentExpression > MemberExpression.left[object.name="window"]',
  message:
    "Do not assign to window — use module exports or top-level declarations.",
};

const NO_MATH_RANDOM: Restriction = {
  selector:
    'CallExpression[callee.object.name="Math"][callee.property.name="random"]',
  message:
    "Use crypto.getRandomValues() or @solana/codecs randomness primitives — Math.random() is not cryptographically secure.",
};

/*- The ways to hand a page a string to parse as HTML. Text placed that
 *  way runs as markup. So text from a server, the chain or a user could
 *  inject script. A sink counts however it is named: `el.innerHTML` and
 *  `el["innerHTML"]` alike. The sinks are the properties `innerHTML`,
 *  `outerHTML` and `srcdoc`; the methods `insertAdjacentHTML`,
 *  `setHTML`, `setHTMLUnsafe`, `parseHTML`, `parseHTMLUnsafe`,
 *  `createContextualFragment` and `parseFromString`; and
 *  `document.write` and `document.writeln`. */
const HTML_SINK_MESSAGE =
  "Do not write HTML strings into the page: clone a <template> from the page's own markup (lib/ui/template.ts), and fill it with textContent, which never parses markup.";

const NO_HTML_SINKS: ReadonlyArray<Restriction> = [
  {
    selector:
      "AssignmentExpression > MemberExpression.left:matches([property.name=/^(innerHTML|outerHTML|srcdoc)$/], [property.value=/^(innerHTML|outerHTML|srcdoc)$/])",
    message: HTML_SINK_MESSAGE,
  },
  {
    selector:
      "CallExpression:matches([callee.property.name=/^(insertAdjacentHTML|setHTML|setHTMLUnsafe|parseHTML|parseHTMLUnsafe|createContextualFragment|parseFromString)$/], [callee.property.value=/^(insertAdjacentHTML|setHTML|setHTMLUnsafe|parseHTML|parseHTMLUnsafe|createContextualFragment|parseFromString)$/])",
    message: HTML_SINK_MESSAGE,
  },
  {
    selector:
      'CallExpression[callee.object.name="document"][callee.property.name=/^write(ln)?$/]',
    message: HTML_SINK_MESSAGE,
  },
];

/*- A module names what it needs at its top. An `import()` loads a
 *  module later, from inside the code. So no reader sees the
 *  dependency, and no tool that walks the imports does. */
const NO_LAZY_IMPORT: Restriction = {
  selector: "ImportExpression",
  message:
    "Import at the top of the module: import() hides the dependency from every reader, and from every tool that walks the imports.",
};

/*- Every way page code could reach a server without the pages' api
 *  module, lib/ui/api.ts. That module sets the action header every
 *  change needs. It also reads every answer's error. A request sent
 *  anywhere else skips both. */
const PAGE_API_MESSAGE =
  "Reach the server through lib/ui/api.ts (getJson, postJson): it sets the action header every change needs, and reads every answer's error.";

/*- Every way page code could keep data in the browser without the
 *  pages' storage module, lib/ui/browser-store.ts. That module takes
 *  the storage from the page's entry point, and words each way a read
 *  or a write can fail. What is kept there, and how little, is
 *  decided in one place (app/staking/ui/kept-past.ts). */
const PAGE_STORE_MESSAGE =
  "Keep data in the browser through lib/ui/browser-store.ts: it takes the storage from the page's entry point, and handles a storage that is full or switched off.";

/** Each app's files, and the page code the apps share. */
const APP_AND_PAGE_FILES = ["app/**/*.{ts,tsx,js,jsx}", "lib/ui/**/*.ts"];

/** An app's server, which is Node code, not page code. */
const APP_SERVER_FILES = "app/*/server/**";

/** The one module of page code that sends requests. */
const PAGE_API_FILE = "lib/ui/api.ts";

/** The one module of page code that reaches the browser's storage. */
const PAGE_STORE_FILE = "lib/ui/browser-store.ts";

/** The globals that send a request. */
const REQUEST_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
].map((name) => ({ name, message: PAGE_API_MESSAGE }));

/** The globals that keep data in the browser. */
const STORE_GLOBALS = [
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "caches",
  "cookieStore",
].map((name) => ({ name, message: PAGE_STORE_MESSAGE }));

/**
 * Bans globals, and the same names reached through `window`, `self`
 * or `globalThis`.
 *
 * @param globals - Each banned name, with what to use in its place.
 * @returns The rule's entry.
 */
function bannedGlobals(
  globals: ReadonlyArray<{ name: string; message: string }>,
): Linter.RuleEntry {
  return ["error", { globals: [...globals], checkGlobalObject: true }];
}

/*- Every way to reach the chain without the rpc decider. One way is
 *  building a kit RPC, transport or subscription. Another is using the
 *  packages kit builds them from. Only the decider's own files may. */
const RPC_DECIDER_MESSAGE =
  "Reach the chain through the rpc decider (lib/rpc/rpc-decider.ts): its rpc, or connectChain in lib/chain/chain-client.ts. An RPC built anywhere else skips failover, pacing and the hold.";

const RPC_DECIDER_FILES = [
  "lib/rpc/rpc-decider.ts",
  "lib/rpc/endpoint-transport.ts",
];

const NO_RPC_OUTSIDE_THE_DECIDER: Linter.RuleEntry = [
  "error",
  {
    paths: [
      {
        name: "@solana/kit",
        importNames: [
          "createSolanaRpc",
          "createSolanaRpcFromTransport",
          "createDefaultRpcTransport",
          "createRpc",
          "createSolanaRpcSubscriptions",
          "createSolanaRpcSubscriptions_UNSTABLE",
          "createSolanaRpcSubscriptionsFromTransport",
          "createDefaultRpcSubscriptionsTransport",
          "createDefaultRpcSubscriptionsChannelCreator",
          "createDefaultSolanaRpcSubscriptionsChannelCreator",
          "createRpcSubscriptionsTransportFromChannelCreator",
          "createSubscriptionRpc",
        ],
        message: RPC_DECIDER_MESSAGE,
      },
      ...[
        "@solana/rpc",
        "@solana/rpc-spec",
        "@solana/rpc-transport-http",
        "@solana/rpc-subscriptions",
        "@solana/rpc-subscriptions-spec",
        "@solana/rpc-subscriptions-channel-websocket",
        "@solana/web3.js",
        "@solana/web3-compat",
      ].map((name) => ({ name, message: RPC_DECIDER_MESSAGE })),
    ],
  },
];

/** No line of code runs past 80 columns; text within a line may. */
const MAX_LEN: Linter.RuleEntry = [
  "error",
  {
    code: 80,
    ignoreUrls: true,
    ignoreStrings: true,
    ignoreTemplateLiterals: true,
    ignoreRegExpLiterals: true,
    ignoreComments: true,
  },
];

const SHARED_RULES: Linter.RulesRecord = {
  complexity: ["error", { max: 17 }],
  "max-len": MAX_LEN,
  "max-lines": [
    "error",
    { max: 500, skipBlankLines: true, skipComments: true },
  ],
  "no-var": "error",
  "prefer-const": ["error", { destructuring: "all" }],
  eqeqeq: ["error", "always"],
  "no-extend-native": "error",

  "no-warning-comments": [
    "error",
    {
      terms: ["prettier-ignore"],
      location: "anywhere",
    },
  ],

  "no-restricted-syntax": [
    "error",
    NO_WINDOW_ASSIGNMENT,
    NO_MATH_RANDOM,
    NO_LAZY_IMPORT,
    ...NO_HTML_SINKS,
  ],

  "no-restricted-imports": NO_RPC_OUTSIDE_THE_DECIDER,
};

export default tseslint.config(
  {
    /*- A disable directive that suppresses nothing fails
     *  `npm run lint:js`. So a per-line exception cannot outlive the
     *  code it excused. */
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },

  {
    ignores: [
      "node_modules/**",
      "coverage/**",
      "**/dist/**",
      "tmp/**",
      "**/build/**",
      "**/*.min.js",
    ],
  },

  // Base ESLint recommended for all JS/TS files
  js.configs.recommended,

  // TypeScript recommended; its type-checked variant is not used
  ...tseslint.configs.recommended,

  // Shared rules across all linted source
  {
    files: ["**/*.{js,ts,tsx,mjs,cjs}"],
    plugins: {
      n: nPlugin,
    },
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
    rules: {
      ...SHARED_RULES,
      // Replace the JS no-unused-vars with the TS-aware version
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          vars: "all",
          args: "after-used",
          argsIgnorePattern: "^_",
          caughtErrors: "all",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      // Skill: never use `any`
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      // Skill: use Array<T>, never T[]
      "@typescript-eslint/array-type": ["error", { default: "generic" }],
      // Console allowed; programs and tests legitimately log
      "no-console": ["warn", { allow: ["log", "warn", "error", "info"] }],
      // Catch typos / stale paths in import statements
      "n/no-missing-import": [
        "error",
        {
          tryExtensions: [".ts", ".js", ".mjs"],
          /*- This setting lets `n/no-missing-import` find a package's
           *  own `.js` file. In a TypeScript file,
           *  `n/no-missing-import` reads a `.js` import as its `.ts`
           *  source. It looks for nothing else. This project's own
           *  imports name `.ts` files. So a `.js` import is a package's
           *  own JavaScript file, such as `ajv/dist/2020.js`. Let it
           *  resolve as itself, after the `.ts` it would otherwise
           *  be. */
          resolverConfig: { extensionAlias: { ".js": [".ts", ".js"] } },
        },
      ],
    },
  },

  // Test files — relax three rules that don't apply in tests
  {
    files: ["tests/**/*.{ts,js}", "**/*.test.{ts,js}"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          vars: "all",
          args: "after-used",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "none",
        },
      ],
      "no-console": "off",
      // Tests may use Math.random() for fuzz testing — keep the other bans
      "no-restricted-syntax": [
        "error",
        NO_WINDOW_ASSIGNMENT,
        NO_LAZY_IMPORT,
        ...NO_HTML_SINKS,
      ],
    },
  },

  // The rpc decider builds the one kit RPC, on its own transport
  {
    files: RPC_DECIDER_FILES,
    rules: { "no-restricted-imports": "off" },
  },

  /*- Browser / frontend code: the apps' pages, and the page code they
   *  share in lib/ui/ */
  {
    files: APP_AND_PAGE_FILES,
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },

  /*- Page code reaches its server through lib/ui/api.ts alone. An app's
   *  server is Node code, and sends requests of its own. */
  {
    files: APP_AND_PAGE_FILES,
    ignores: [APP_SERVER_FILES, PAGE_API_FILE, PAGE_STORE_FILE],
    rules: {
      "no-restricted-globals": bannedGlobals([
        ...REQUEST_GLOBALS,
        ...STORE_GLOBALS,
      ]),
    },
  },
  /*- Page code keeps data in the browser through
   *  lib/ui/browser-store.ts alone. Each of the two modules is held
   *  to the other's ban: one rule's entry for a file replaces
   *  another's, so each is written out. */
  {
    files: [PAGE_API_FILE],
    rules: { "no-restricted-globals": bannedGlobals(STORE_GLOBALS) },
  },
  {
    files: [PAGE_STORE_FILE],
    rules: { "no-restricted-globals": bannedGlobals(REQUEST_GLOBALS) },
  },

  /*- Page code names no class and no id that starts with a digit. So no
   *  selector needs an escape. An app's server names none at all. */
  {
    files: APP_AND_PAGE_FILES,
    ignores: [APP_SERVER_FILES],
    plugins: {
      "gofurs-del-sol": {
        rules: { "no-digit-first-css-identifier": noDigitFirstCssIdentifier },
      },
    },
    rules: { "gofurs-del-sol/no-digit-first-css-identifier": "error" },
  },

  // Prettier — disable conflicting formatting rules.
  prettierConfig,

  /*- Prettier's config switches the line-length rule off with the
   *  formatting rules. It is no formatting rule here: Prettier cannot
   *  break every line, and one it leaves too long is rewritten by
   *  hand. So the rule is switched back on, after Prettier's config. */
  { rules: { "max-len": MAX_LEN } },
);
