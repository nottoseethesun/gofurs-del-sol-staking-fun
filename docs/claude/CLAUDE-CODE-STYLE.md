# Code Style and Formatting Rules

Companion to [CLAUDE.md](../../CLAUDE.md). Collects the formatting and
lint rules most commonly violated, so they are impossible to miss.

## Table of Contents

- [TypeScript — Prettier](#typescript--prettier)
- [File Size](#file-size)
- [Complexity](#complexity)
- [ESLint](#eslint)
- [Module Structure](#module-structure)
- [Comments](#comments)
- [Naming and Identifiers](#naming-and-identifiers)
- [TypeScript-Specific](#typescript-specific)
- [CSS](#css)
- [Markdown Documents](#markdown-documents)

---

## TypeScript — Prettier

- **Prettier is enforced** by `npm run check`, which runs `npm run format:check` over every TS / JS / JSON / Markdown / YAML file. Run `npm run format` (or `npm run lint:fix`) to fix.
- **A formatting gate checks; it never silently rewrites.** A hook that reformats during commit invalidates the `npm run check` that just passed. The committed bytes are no longer the bytes that were checked. Prettier can also expand compact lines past the 500-line `max-lines` limit. The project has no pre-commit hook. If one is added, it must run `npm run lint` / `npm run check`. It must **fail** on an unformatted file rather than fixing it in place. Format first, then check, then commit.
- **NEVER add `// prettier-ignore`** directives. A legitimate use requires a comment justifying it and the user's approval.
- When Prettier expands code past the 500-line limit, **split the file** into smaller modules.

## File Size

- Every TypeScript file under `tests/`, `lib/`, `scripts/` and `app/` ≤ **500 non-comment lines**, blank lines not counted either. ESLint's `max-lines` enforces it, for `.tsx` files too.
- When a file grows past 500 lines, **split it** along a real boundary. One example: `lib/staking/` keeps the staking program's arithmetic (`math.ts`), its account layouts (`layouts.ts`) and its instructions (`instructions.ts`) in a module each.
- Split one file at a time. Verify `npm run check` after each split.

## Complexity

- No TypeScript function with cyclomatic complexity > **17** (ESLint `complexity: ["error", { max: 17 }]`).
- When a function exceeds the limit, **extract helpers** — do not restructure the entire module.

## ESLint

- ESLint `--max-warnings 0` — warnings are treated as errors.
- **No `eslint-disable`**, for a main lint rule or a security one: `tests/lint-config.test.ts` fails a comment that switches a rule off. Where a security lint flags an intentional pattern, `eslint-security.config.ts` exempts that file from that one rule, with the reason, and [CLAUDE-SECURITY.md § Exempt files](CLAUDE-SECURITY.md#exempt-files) lists it.
- Never exclude an entire _project-authored_ file from any lint pass.

## Module Structure

- **Imports at the top of the module, always.** No dependency is pulled in lazily inside a function body. Write no `await import()` for an ordinary dependency. Reserve dynamic import for genuine code-splitting at a UI boundary. ESLint refuses every `import()` (`no-restricted-syntax`). A genuine split is named in `eslint.config.ts` first. A deferred import hides the dependency graph from every reader and every tool that walks it, and it usually signals a module cycle that wants breaking instead.
- **No barrel / aggregator re-exports.** Import from the module that owns the symbol, never from an `index.ts` that merely forwards it. Barrels make the real dependency invisible, defeat dead-code elimination, and turn a single edit into a cascade of re-export churn. TypeScript modules, test helpers, and types are all imported from their owner.

## Comments

- **Multi-line comments use the block form, not stacked line comments.** `/*- … */` rather than a run of `//` lines. A block is one unit to edit, re-wrap and delete, and it cannot lose a line to a stray reformat the way a `//` run can.
- **Doc comments are the exception, because the tooling demands them.** TSDoc is `/** … */`. That is API surface, not commentary — never convert a doc comment to the block form. [CLAUDE.md](../../CLAUDE.md) requires full TSDoc coverage. The block-form rule governs every multi-line comment that is _not_ a doc comment.
- **A doc comment answers three questions, in order: what the item does, how it works, and how it fits the rest of the program.** Open with the job in plain words, then descend from general to specific. Introduce every term before leaning on it. Prefer prose to bullets for reasoning, because bullets cannot carry "and therefore". Mechanics come last — where a value is read from, the `null` case — followed by the TSDoc tags. An error section says why the call fails, not only when: TSDoc's `@throws`. Never retell the bug that prompted the code; the incident belongs in the commit message or the regression test's header ([CLAUDE-BEST-PRACTICES.md § Documentation](CLAUDE-BEST-PRACTICES.md#documentation)).
- **A comment that names a symbol is a claim.** Before leaving a comment you edited, grep every function, module, flag and config key it names. No gate catches a comment that describes behavior the code does not have, and touching the comment is when its claims are cheapest to check.
- **Name the color, and use the name.** Every color code is written once, in a variable named for the color. A color code is a hex code, an RGB triple, or an ANSI color escape. In TypeScript, that is `const AZURE: HexColor = "#74BDF7";`. In CSS, it is `--gofurs-azure: #74bdf7;`. A hyphen or space in the color's name is a word break: sun-gold is `SUN_GOLD` as a constant, `sunGold` where camelCase applies, and `--gofurs-sun-gold` in CSS. Everything else uses the name, never the raw code. A role, such as CSS's `--gofurs-action`, refers to a color by its name, and a tint mixes the role with transparency (`color-mix(in srgb, var(--gofurs-action) 10%, transparent)`) rather than repeating its channels. A tests file pins colors with names of its own. A bare code is unreadable in review, gives a diff no way to show intent, and, written twice, is two colors to keep in step.

## Naming and Identifiers

- **Solana pubkeys: base58** in code and logs. Kit's `Address` is the base58 string already. Never log the byte array.
- **Token amounts:** use `bigint` lamports, or the token's smallest unit, in code; convert to display units (SOL, token decimals) only at the UI boundary. Log both forms when shown to humans: `balance= 1000000000 (SOL 1.000)`.
- **All dollar amounts denominated in USD.**
- **Log signatures and pubkeys with a space after `=`** — `signature= %s`, `pubkey= %s` — so the value is a separate word that can be double-click-copied.
- **A line that logs an http error logs the reply with it**, which says why. Any api key the request carried is taken out of the reply. A message a person may be shown, such as an error a page displays, names the status alone. Code written before this rule changes one case at a time, when asked.

## TypeScript-Specific

- **`tsconfig.json` type-checks; `tsx` runs.** `tsx` runs TypeScript without type-checking it, so `npm run typecheck` (`tsc -p tsconfig.json`, which emits nothing) is the check, and it runs in `npm run check`. See [CLAUDE.md](../../CLAUDE.md).
- **`strict: true`** in `tsconfig.json`. No implicit `any`.
- **`noUncheckedIndexedAccess: true`** likewise — array indexing returns `T | undefined`, which forces explicit checks.
- **Type-only imports use `import type`** to keep the runtime bundle clean.
- **Prefer Kit's transaction-message builders, joined by `pipe`** (`@solana/kit`), over manual `Transaction` construction. The builders catch invalid combinations at the type level.

## CSS

- All custom CSS classes prefixed with `gofurs-`, so a page's classes never collide with another stylesheet's. stylelint's `selector-class-pattern` and html-validate's `class-pattern` refuse a class without the prefix.
- **No CSS name starts with a digit**: no class, id, keyframes, custom property, layer or container. CSS cannot begin a name with a digit. So a selector names such a class only with an escape, as `.\39 a`. Three lints refuse the name. stylelint refuses it in a stylesheet, and the escape with it. html-validate refuses a class or an id in a page. ESLint's `gofurs-del-sol/no-digit-first-css-identifier` refuses a class or an id in page code.
- **Every button, link and field has its words in the HTML**, as text, a label or an `aria-label`. A heading is at most one level below the one before it. html-validate refuses a page that breaks either. Never switch one of its accessibility checks off: a test holds them all on (`tests/lint-config-markup.test.ts`).
- **A button whose words are data stays empty in its `<template>`**, since the page code writes them. Never put a word there for the lint alone: the page code would only replace it. The template opens with the comment `<!-- [html-validate-disable-block text-content: the page code writes the button's words] -->`, which leaves what that one template holds out of the check for a button's words. Each such comment needs the owner's yes. Three have it, in `index.html`: a lock-up preset, a wallet in the list to pick from, and a choice under USD Price Updates. A test holds the pages to these three, each with one button (`tests/page-markup.test.ts`).
- No inline `style="..."` in HTML / JSX (except dynamic JS-set numeric values).
- All styles in external `.css` files (or co-located CSS modules) — zero inline `<style>` blocks.
- **Never `!important`.** It is a specificity override that the next rule has to override in turn. Fix the selector ordering or the selector itself.
- **Never the `zoom` property.** It is non-standard, it interacts unpredictably with layout and hit-testing, and `transform: scale()` or a real sizing rule expresses the intent honestly.

## Markdown Documents

- Every user-facing document with more than one section opens with a clickable **Table of Contents**: the README, each Markdown file under `docs/` outside `docs/claude/`, and the READMEs of `config/` and `spec/`. It is a `## Table of Contents` heading listing each `##` and `###` heading as a link to its anchor, nested as the headings are. A new or renamed heading gets its entry in the same change. markdownlint's link-fragment rule catches an entry whose anchor no longer exists, but not a heading left out, so review checks that.
