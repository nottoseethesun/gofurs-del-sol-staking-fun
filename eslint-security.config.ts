/*-
 * Security-focused ESLint config (separate from main lint).
 * Run via: npm run audit:security
 *
 * Uses eslint-plugin-security for vulnerability patterns and
 * eslint-plugin-no-secrets for entropy-based secret detection. It also
 * runs this project's own rule, gofurs-del-sol/no-secret-logging
 * (scripts/eslint-rules/no-secret-logging.ts).
 *
 * Severity: rules are set to "warn", but `npm run audit:security` runs
 * with --max-warnings 0 — a warning fails the gate. "warn" here means
 * "error, reported as a warning."
 *
 * Whether two rules run depends on a stated invariant, not on how
 * noisy they are. `security/detect-object-injection` is off, because
 * its invariant holds. If it stops holding, turn that rule on.
 * `security/detect-non-literal-fs-filename` is on, because its
 * invariant is kept by a short list of exempt modules. See
 * docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions", which lists
 * each one with its reason.
 *
 * Some files are exempt from one rule each. Each exemption below gives
 * its reason.
 */

import security from "eslint-plugin-security";
import noSecrets from "eslint-plugin-no-secrets";
import tseslint from "typescript-eslint";
import { noSecretLogging } from "./scripts/eslint-rules/no-secret-logging.ts";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "coverage/**",
      "**/dist/**",
      "tmp/**",
      "**/build/**",
    ],
  },

  {
    /*- A disable directive that suppresses nothing fails
     *  `npm run audit:security`, as it fails `npm run lint:js`. So a
     *  per-line exception cannot outlive the code it excused. */
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },

  {
    files: ["**/*.{js,ts,tsx,mjs,cjs}"],
    plugins: {
      security,
      "no-secrets": noSecrets,
      "gofurs-del-sol": { rules: { "no-secret-logging": noSecretLogging } },
    },
    languageOptions: {
      /*- The TypeScript parser reads plain JavaScript too. Without it
       *  this pass falls back to espree, which cannot parse type
       *  syntax. So every .ts file that declares a type would be a
       *  parse error. */
      parser: tseslint.parser,
      ecmaVersion: 2023,
      sourceType: "module",
    },
    rules: {
      // ── eslint-plugin-security ──────────────────
      "security/detect-unsafe-regex": "warn",
      "security/detect-non-literal-regexp": "warn",
      /*- Generic class: path traversal. ON, so that a path built from
       *  a value is looked at wherever it appears. No request reaches a
       *  filesystem path in this project. The person who starts the app
       *  may name a folder or a file on the command line (--data,
       *  --overrides, --log-file), and no one else. The few modules
       *  that open a path held in a variable are exempt below, each
       *  with its reason. */
      "security/detect-non-literal-fs-filename": "warn",
      "security/detect-eval-with-expression": "warn",
      "security/detect-no-csrf-before-method-override": "warn",
      "security/detect-possible-timing-attacks": "warn",
      "security/detect-pseudoRandomBytes": "warn",
      "security/detect-child-process": "warn",
      "security/detect-new-buffer": "warn",
      "security/detect-disable-mustache-escape": "warn",
      "security/detect-non-literal-require": "warn",
      /*- Generic class: object injection / prototype pollution. OFF
       *  while this invariant holds — no untrusted value is ever used
       *  as a property key. Bracket access is on key sets this repo
       *  owns. */
      "security/detect-object-injection": "off",

      // ── eslint-plugin-no-secrets ────────────────
      /*- Entropy-based detection of high-entropy strings that look like
       *  secrets (API keys, private keys, mnemonics). Solana base58
       *  pubkeys are 44 chars and can be flagged. Exempt a known public
       *  value by its identifier in `ignoreIdentifiers` below. Never
       *  use an inline directive. The main ESLint pass,
       *  `npm run lint:js`, does not load this plugin. So it would
       *  report the directive as unused. */
      "no-secrets/no-secrets": [
        "warn",
        {
          tolerance: 4.5,
          additionalDelimiters: ["0x"],
          /*- No identifier is exempt. Public chain values live in
           *  config/defaults/*.json, and the tests' in
           *  tests/fixtures/*.json. This pass reads neither. Never
           *  add a pattern that matches base58 in general here. A
           *  leaked 64-byte secret key has the same shape as a
           *  signature. */
          ignoreIdentifiers: [],
        },
      ],

      // ── This project's own rule ─────────────────
      /*- Generic class: secrets in logs. A log call is handed no value
       *  whose name says it holds a secret. The name is a password's, a
       *  key's, a token's or a seed's. A slip is reworked, never
       *  excused. An inline directive would fail `npm run lint:js`, the
       *  main pass. That pass does not load this rule. See
       *  scripts/eslint-rules/no-secret-logging.ts. */
      "gofurs-del-sol/no-secret-logging": "warn",
    },
  },

  {
    /*- The one module that reads config files. Each path it reads is
     *  the fixed config/ directory, then a file name. One of two layer
     *  names may come between. The file name must be a bare
     *  `name.json`. So the path cannot leave config/. Only this rule is
     *  relaxed, and only here; see docs/claude/CLAUDE-SECURITY.md,
     *  "Per-line exceptions". */
    files: ["lib/config/read-config.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The build's files, and the build that writes them. Each path is
     *  a constant place under the app's own dist/ or ui/, or a file
     *  the page's own HTML names beside it. None comes from a request
     *  or a command-line argument. See docs/claude/CLAUDE-SECURITY.md,
     *  "Per-line exceptions". */
    files: ["lib/storage/build-file.ts", "scripts/build-page/index.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The page files' reader. It reads the app's page files from the
     *  app's own map of constant locations, by the name the page asks
     *  for. So no path comes from a request. See
     *  docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions". */
    files: ["lib/http/page-files.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The app's own data file, settings.json. It is in the app's
     *  folder under the person's home, or in the one the person names
     *  with --data. Its name is a constant of the app. No path comes
     *  from a request. See docs/claude/CLAUDE-SECURITY.md, "Per-line
     *  exceptions". */
    files: ["lib/storage/data-file.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The record of the copy of the app that runs, running.json. It is
     *  in the account's folder for the app's data, or in the one the
     *  person names with --data. Its name is a constant of the module.
     *  No path comes from a request. See
     *  docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions". */
    files: ["lib/storage/run-record.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The app's two logs. They are in the app's folder of logs, under
     *  the names in config/defaults/logging.json, which must be bare
     *  file names; or the log is the file the person names with
     *  --log-file, and the error log is beside it. No path comes from a
     *  request. See docs/claude/CLAUDE-SECURITY.md, "Per-line
     *  exceptions". */
    files: ["lib/log/log-file.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The maker of the desktop icon. It looks at the person's own
     *  desktop and applications folders, as the system names them, and
     *  at the place of the Node.js that runs it. No path comes from a
     *  request or a command-line argument. See
     *  docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions". */
    files: ["scripts/desktop-icon/index.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The repository's own files, for the gate's checks:
     *  lint:unused-modules, audit:keys and test:folders-kept. Every
     *  path the reader opens is one git lists, or one under a path a
     *  check names in its code. No path comes from a request or a
     *  command-line argument. See docs/claude/CLAUDE-SECURITY.md,
     *  "Per-line exceptions". */
    files: ["lib/storage/repository-files.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The model checks, npm run spec. They read each Spin model in the
     *  repository's own spec/, by a name scripts/spec/runs.ts lists.
     *  They make and remove folders of their own under the system's
     *  temp directory, and write the last run's report to
     *  logs/spec-report.txt. No path comes from a request, and --model
     *  must name a model runs.ts lists. See
     *  docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions". */
    files: ["scripts/spec/index.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The install test, npm run test-install. It has npm pack write
     *  the app's package into a folder it makes under the system's temp
     *  directory, reads it there, and removes the folder. The package's
     *  name and version are package.json's. It also reads the
     *  repository's own README. No path comes from a request or a
     *  command-line argument. See docs/claude/CLAUDE-SECURITY.md,
     *  "Per-line exceptions". */
    files: ["scripts/test-install/index.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The one module that builds a route's path pattern. The pattern
     *  comes from a path a route table writes in code. Its `{id}` is
     *  one fixed pattern: 1 to 64 letters, digits and hyphens. No
     *  request shapes it. Only this rule is relaxed, and only here;
     *  see docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions". */
    files: ["lib/http/id-path.ts"],
    rules: {
      "security/detect-non-literal-regexp": "off",
    },
  },

  {
    /*- The test helper that reads the saved pool. It opens one file,
     *  tests/fixtures/mainnet-stake-pool.json, at a location that is a
     *  constant of the module. See docs/claude/CLAUDE-SECURITY.md,
     *  "Per-line exceptions". */
    files: ["tests/helpers/pool-fixture.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The tests' look at the disk itself. It reads and writes files
     *  for the tests of modules that do: a module's own reader cannot
     *  vouch for its writer. Every path is in a folder the test made
     *  under the system's temp directory, and removes, or is a constant
     *  place in the repository, which is only read. See
     *  docs/claude/CLAUDE-SECURITY.md, "Per-line exceptions". */
    files: ["tests/helpers/base-disk.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },

  {
    /*- The tests of the two modules that read and write files. Each
     *  looks at the disk itself to see what its module did there: a
     *  module's own reader cannot vouch for its writer. Every path is
     *  in a folder the test made under the system's temp directory,
     *  and removes. See docs/claude/CLAUDE-SECURITY.md, "Per-line
     *  exceptions". */
    files: ["tests/build-file.test.ts", "tests/repository-files.test.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
    },
  },
);
