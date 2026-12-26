/**
 * Types for two ESLint packages that ship none. So importing them in
 * the ESLint configs is not an implicit `any`. Each is typed with
 * ESLint's own types, as the configs use it. `eslint-plugin-security`
 * is a plugin, and `eslint-config-prettier` is a config.
 */

declare module "eslint-plugin-security" {
  import type { ESLint } from "eslint";

  /** eslint-plugin-security, used in `eslint-security.config.ts`. */
  const plugin: ESLint.Plugin;
  export default plugin;
}

declare module "eslint-config-prettier" {
  import type { Linter } from "eslint";

  /** Turns off the rules Prettier owns; last in `eslint.config.ts`. */
  const config: Linter.Config;
  export default config;
}
