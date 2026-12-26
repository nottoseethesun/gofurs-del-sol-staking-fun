/**
 * The model checks `npm run spec` makes. They cover each SPIN model
 * under `spec/`, and the configurations it is checked in. They also
 * give the properties each configuration is known to fail. They give
 * the RAM a search may use too.
 *
 * A configuration is a set of `-D` flags over the model's own defaults.
 * Each model's defaults are its first configuration, the current
 * design.
 *
 * A known failure is a property the model shows broken today. Each one
 * is a race spec/README.md explains. The gate passes while each still
 * fails, and fails once one holds. So this list stays true. A fix takes
 * its property off it. No model has one today.
 *
 * Each model's mutants are listed in `mutants.ts`. They are its design
 * rules, switched off one at a time.
 *
 * A search may use its configuration's limit. That limit is far over
 * what the configuration's largest search used when measured, on
 * 2026-12-25: each used under 200 MB. A search may never use more than
 * the machine's budget. That budget is half its RAM, and at most the
 * cap in `spin.json`, which a machine may change in its own override.
 *
 * @module
 */

import { MUTANTS, type Mutant } from "./mutants.ts";

/** One configuration of a model. */
export interface ModelRun {
  /** Names it in the report, such as `current design`. */
  readonly name: string;
  /** The preprocessor flags that set it, such as `-DNREQ=3`. */
  readonly flags: ReadonlyArray<string>;
  /** The most RAM one search may use, in MB: pan's `-DMEMLIM`. */
  readonly memoryMb: number;
  /** The properties the model shows broken today. */
  readonly knownFailures: ReadonlyArray<string>;
}

/** A model, the configurations it is checked in, and its mutants. */
export interface Model {
  /** Its name, as `--model` takes it: its file's name in `spec/`, without `.pml`. */
  readonly name: string;
  /** Its configurations, its defaults first. */
  readonly runs: ReadonlyArray<ModelRun>;
  /** Its design rules, each switched off: checked before its configurations. */
  readonly mutants: ReadonlyArray<Mutant>;
}

/** The share of the machine's RAM the searches may use. */
export const MEMORY_SHARE = 0.5;

/** Bytes in a megabyte, as pan's `-DMEMLIM` counts one. */
const MB = 1024 * 1024;

/**
 * The most RAM a search may use on a machine.
 *
 * @param totalBytes - The machine's RAM, as `os.totalmem()` reports it.
 * @param capMb - The most any search may use, from `spin.json`
 *   (`lib/config/spin-settings.ts`), in MB.
 * @returns Half of it, and never more than the cap, in MB.
 */
export function memoryBudgetMb(totalBytes: number, capMb: number): number {
  return Math.min(Math.floor((totalBytes / MB) * MEMORY_SHARE), capMb);
}

/** Every model, in the order they are checked. */
export const MODELS: ReadonlyArray<Model> = [
  {
    name: "transaction",
    runs: [
      {
        name: "current design",
        flags: [],
        memoryMb: 1_000,
        knownFailures: [],
      },
    ],
    mutants: MUTANTS.transaction,
  },
  {
    name: "cache",
    runs: [
      {
        name: "current design",
        flags: [],
        memoryMb: 1_000,
        knownFailures: [],
      },
    ],
    mutants: MUTANTS.cache,
  },
  {
    name: "pages",
    runs: [
      {
        name: "current design",
        flags: [],
        memoryMb: 1_000,
        knownFailures: [],
      },
    ],
    mutants: MUTANTS.pages,
  },
  {
    name: "stored-history",
    runs: [
      {
        name: "current design",
        flags: [],
        memoryMb: 1_000,
        knownFailures: [],
      },
    ],
    mutants: MUTANTS["stored-history"],
  },
  {
    name: "settings",
    runs: [
      {
        name: "current design",
        flags: [],
        memoryMb: 1_000,
        knownFailures: [],
      },
    ],
    mutants: MUTANTS.settings,
  },
  {
    name: "rpc-failover",
    runs: [
      {
        name: "current design",
        flags: [],
        memoryMb: 4_000,
        knownFailures: [],
      },
    ],
    mutants: MUTANTS["rpc-failover"],
  },
];

/**
 * Finds a model by its name.
 *
 * @param name - The model's name, as `--model` takes it.
 * @returns The model, or `undefined` when there is none by that name.
 */
export function modelNamed(name: string): Model | undefined {
  return MODELS.find((model) => model.name === name);
}
