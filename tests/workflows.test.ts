/**
 * Tests of the rules every GitHub Actions workflow of this repository
 * keeps, and its own action with them, read as text against what the
 * CI rules promise (docs/claude/CLAUDE-CI.md, "What Runs on the
 * Remote"). An action is named by the full commit of a release. A
 * workflow gives no permission at its top, and each job names its own.
 * Every install is `npm ci --ignore-scripts`.
 *
 * No workflow is run and nothing is fetched. No commit of an action is
 * written here either: the tests hold the files to a form. What each
 * workflow does is tested in `workflows-each.test.ts`.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  npmScripts,
  packageField,
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";
import {
  actionFiles,
  commandsIn,
  everyFile,
  scriptsRun,
  stepsIn,
  workflowFiles,
  workflows,
} from "./helpers/scripts-workflows.ts";
import type { Placed, Step } from "./helpers/scripts-workflows.ts";

/** The folder the workflows are in. */
const WORKFLOWS = ".github/workflows/";

/** The workflow that runs the gate. */
const CI = `${WORKFLOWS}ci.yml`;

/** The workflow that stages a release. */
const PUBLISH = `${WORKFLOWS}publish.yml`;

/** The one way a workflow installs. */
const INSTALL = "npm ci --ignore-scripts";

/** The repository's own action, which installs zizmor and actionlint. */
const LINTERS = "./.github/actions/install-workflow-linters";

/**
 * A release's full name, as the comment beside an action gives it. A
 * shorter one, such as `v4`, is most often a tag that moves on with each
 * release.
 */
const RELEASE = /^v\d+\.\d+\.\d+$/;

/** Each action whose own release has a shorter name, with that name. */
const SHORT_RELEASES: ReadonlyMap<string, string> = new Map([
  ["canonical/setup-lxd", "v1"],
]);

/**
 * The npm scripts that lint the workflows, each by zizmor or actionlint
 * or by a script that runs them. Neither tool is an npm package.
 */
const LINTS_WORKFLOWS: ReadonlyArray<string> = [
  "check",
  "check:ci",
  "lint",
  "lint:github-actions",
  "lint:zizmor",
  "lint:actionlint",
];

/**
 * Writes a step for a failure's message.
 *
 * @param placed - The step, with where it is.
 * @returns Its file, its action and the comment beside it.
 */
function shown({ file, step }: Placed): string {
  return `${file}: ${step.uses} # ${step.release}`;
}

/**
 * Says whether a step uses an action of this repository.
 *
 * @param uses - The action, as written.
 * @returns Whether it is named by a path from the root.
 */
function isOwn(uses: string): boolean {
  return uses.startsWith("./");
}

/**
 * Says whether an action is named by a full commit: an owner, a
 * repository, a folder of it or none, and 40 hexadecimal digits.
 *
 * @param uses - The action, as written.
 * @returns Whether it is.
 */
function namesCommit(uses: string): boolean {
  const [name = "", commit = "", ...more] = uses.split("@");
  const parts = name.split("/");
  return (
    more.length === 0 &&
    /^[0-9a-f]{40}$/.test(commit) &&
    parts.length >= 2 &&
    parts.every((part) => /^[\w.-]+$/.test(part))
  );
}

/**
 * Says whether the comment beside an action names one of its releases.
 *
 * @param step - The step that uses the action.
 * @returns Whether it does.
 */
function namesRelease({ uses, release }: Step): boolean {
  const [name = ""] = uses.split("@");
  return RELEASE.test(release) || SHORT_RELEASES.get(name) === release;
}

/**
 * Groups values by a key.
 *
 * @param pairs - Each key with one of its values.
 * @returns Each key that has more than one value, with them.
 */
function manyValued(
  pairs: ReadonlyArray<readonly [string, string]>,
): Array<string> {
  const values = new Map<string, Set<string>>();
  for (const [key, value] of pairs) {
    values.set(key, (values.get(key) ?? new Set<string>()).add(value));
  }
  return [...values]
    .filter(([, found]) => found.size > 1)
    .map(([key, found]) => `${key}: ${[...found].join(", ")}`);
}

/**
 * Reads the lowest Node `package.json` allows, from its `engines`.
 *
 * @returns The version, as a workflow writes it.
 */
function lowestNode(): string {
  const engines = packageField("engines");
  assert.ok(typeof engines === "object" && engines !== null);
  assert.ok("node" in engines && typeof engines.node === "string");
  const lowest = /^>=(\d+)$/.exec(engines.node)?.[1];
  assert.ok(lowest !== undefined, `engines.node is ${engines.node}`);
  return lowest;
}

/**
 * Lists the workflows the CI rules' table names.
 *
 * @returns Each file's name, sorted.
 */
function listedInRules(): Array<string> {
  const text = repositoryText("docs/claude/CLAUDE-CI.md");
  const section = text.split("\n## What Runs on the Remote\n")[1] ?? "";
  return (section.split("\n## ")[0] ?? "")
    .split("\n")
    .flatMap((row) => /^\| `([^`]+)`/.exec(row)?.[1] ?? [])
    .sort();
}

describe("the workflows GitHub runs", () => {
  test("are the five the CI rules list, each a file of .github/workflows/", () => {
    const names = workflowFiles().map((file) => file.slice(WORKFLOWS.length));
    assert.deepEqual(names, [
      "ci.yml",
      "install-test.yml",
      "pages.yml",
      "publish.yml",
      "security-audit.yml",
    ]);
    assert.deepEqual(listedInRules(), names);
  });

  test("each have a job, and each job a step", () => {
    for (const { file, jobs } of everyFile()) {
      assert.ok(jobs.length > 0, file);
      for (const { id, steps } of jobs) {
        assert.ok(steps.length > 0, `${file}, ${id}`);
      }
    }
  });
});

describe("an action a step uses", () => {
  test("is named by the full commit of a release, with the release in a comment beside it", () => {
    const outside = stepsIn(everyFile()).filter(
      ({ step }) => step.uses !== "" && !isOwn(step.uses),
    );
    assert.ok(outside.length > 0);
    assert.deepEqual(
      outside.filter(({ step }) => !namesCommit(step.uses)).map(shown),
      [],
      "each is named by a full commit",
    );
    assert.deepEqual(
      outside.filter(({ step }) => !namesRelease(step)).map(shown),
      [],
      "each has its release beside it, as v1.2.3",
    );
  });

  test("would be refused under a tag, a branch or a short commit, which can each be moved or mistaken", () => {
    const commit = "a1".repeat(20);
    assert.equal(namesCommit(`actions/checkout@${commit}`), true);
    assert.equal(namesCommit(`actions/cache/restore@${commit}`), true);
    for (const uses of [
      "actions/checkout",
      "actions/checkout@v4",
      "actions/checkout@v4.4.0",
      "actions/checkout@main",
      `actions/checkout@${commit.slice(0, 7)}`,
      `actions/checkout@${commit.slice(0, 39)}`,
      `actions/checkout@${commit}0`,
      `actions/checkout@${commit}@v4`,
      `checkout@${commit}`,
      `docker://node@${commit}`,
    ]) {
      assert.equal(namesCommit(uses), false, uses);
    }
    const beside = (name: string, release: string): boolean =>
      namesRelease({
        uses: `${name}@${commit}`,
        release,
        commands: [],
        settings: {},
      });
    assert.equal(beside("actions/checkout", "v4.4.0"), true);
    for (const release of ["", "v1", "v4", "v4.4", "4.4.0", "latest"]) {
      assert.equal(beside("actions/checkout", release), false, release);
    }
  });

  test("may have a release of a shorter name only when it is listed, and is used", () => {
    const used = stepsIn(everyFile()).map(({ step }) => step.uses);
    for (const [name, release] of SHORT_RELEASES) {
      assert.doesNotMatch(release, RELEASE);
      assert.ok(
        used.some((uses) => uses.startsWith(`${name}@`)),
        name,
      );
    }
  });

  test("carries one release for each commit, and one commit for each release", () => {
    const named = stepsIn(everyFile())
      .filter(({ step }) => step.uses.includes("@"))
      .map(({ step }) => {
        const [name = "", commit = ""] = step.uses.split("@");
        return { name, commit, release: step.release };
      });
    assert.deepEqual(
      manyValued(
        named.map(({ name, commit, release }): [string, string] => [
          `${name} at ${commit}`,
          release,
        ]),
      ),
      [],
    );
    assert.deepEqual(
      manyValued(
        named.map(({ name, commit, release }): [string, string] => [
          `${name} ${release}`,
          commit,
        ]),
      ),
      [],
    );
  });

  test("is, when it is this repository's own, a folder that holds an action.yml", () => {
    const own = stepsIn(everyFile()).filter(({ step }) => isOwn(step.uses));
    const files = repositoryList();
    assert.ok(own.length > 0);
    assert.deepEqual(
      own
        .filter(
          ({ step }) => !files.includes(`${step.uses.slice(2)}/action.yml`),
        )
        .map(shown),
      [],
    );
  });

  test("is used by a workflow, when it is this repository's own", () => {
    const used = stepsIn(workflows())
      .filter(({ step }) => isOwn(step.uses))
      .map(({ step }) => `${step.uses.slice(2)}/action.yml`);
    assert.ok(actionFiles().length > 0);
    assert.deepEqual(
      actionFiles().filter((file) => !used.includes(file)),
      [],
    );
  });
});

describe("the permissions a workflow gives", () => {
  test("are none at its top", () => {
    for (const { file, top } of workflows()) {
      assert.deepEqual(
        top
          .map(({ text }) => text)
          .filter((text) => /^permissions\b/.test(text)),
        ["permissions: {}"],
        file,
      );
    }
  });

  test("are named for each job, one by one", () => {
    for (const { file, jobs } of workflows()) {
      for (const { id, permissions } of jobs) {
        assert.ok(permissions !== undefined, `${file}: ${id} names its own`);
        assert.deepEqual(
          permissions.filter(
            (given) => !/^[a-z-]+: (?:read|write)$/.test(given),
          ),
          [],
          `${file}, ${id}`,
        );
      }
    }
  });

  test("let a job write a deploy to Pages and an OpenID Connect token, and one job the files of a release", () => {
    const writes = workflows().flatMap(({ file, jobs }) =>
      jobs.flatMap(({ id, permissions }) =>
        (permissions ?? [])
          .filter((given) => !given.endsWith(": read"))
          .map((given) => `${file.slice(WORKFLOWS.length)}, ${id}: ${given}`),
      ),
    );
    assert.deepEqual(writes.sort(), [
      "pages.yml, deploy: id-token: write",
      "pages.yml, deploy: pages: write",
      "publish.yml, attach: contents: write",
      "publish.yml, stage: id-token: write",
    ]);
  });
});

describe("what a workflow installs and runs", () => {
  test("installs with npm ci --ignore-scripts, and in no other way", () => {
    const installs = commandsIn(everyFile()).filter(({ command }) =>
      /\bnpm (?:ci|install|i|add|update)\b/.test(command),
    );
    assert.deepEqual(
      installs.filter(({ command }) => command !== INSTALL),
      [],
    );
    for (const file of workflowFiles()) {
      assert.ok(
        installs.some((install) => install.file === file),
        `${file} installs`,
      );
    }
  });

  test("installs before a job's first npm script", () => {
    for (const { file, jobs } of workflows()) {
      for (const { id, steps } of jobs) {
        const [first] = steps
          .flatMap(({ commands }) => commands)
          .filter((command) => command.startsWith("npm "));
        assert.equal(first ?? INSTALL, INSTALL, `${file}, ${id}`);
      }
    }
  });

  test("sets up the lowest Node package.json allows, wherever it sets Node up", () => {
    const lowest = lowestNode();
    const setUps = stepsIn(everyFile()).filter(({ step }) =>
      step.uses.startsWith("actions/setup-node@"),
    );
    assert.ok(setUps.length > 0);
    for (const { file, job, step } of setUps) {
      assert.equal(step.settings["node-version"], lowest, `${file}, ${job}`);
    }
  });

  test("sets Node up before a job's first npm command", () => {
    for (const { file, jobs } of workflows()) {
      for (const { id, steps } of jobs) {
        const setUp = steps.findIndex(({ uses }) =>
          uses.startsWith("actions/setup-node@"),
        );
        const firstNpm = steps.findIndex(({ commands }) =>
          commands.some((command) => command.startsWith("npm ")),
        );
        if (firstNpm < 0) continue;
        assert.ok(setUp >= 0 && setUp < firstNpm, `${file}, ${id}`);
      }
    }
  });

  test("runs only npm scripts package.json declares", () => {
    const declared = npmScripts();
    const run = commandsIn(everyFile()).flatMap(({ file, command }) =>
      scriptsRun(command).map((script) => ({ file, script })),
    );
    assert.ok(run.length > 0);
    assert.deepEqual(
      run.filter(({ script }) => !Object.hasOwn(declared, script)),
      [],
    );
  });

  test("runs no script that fetches a token's logo", () => {
    const fetching = Object.entries(npmScripts())
      .filter(
        ([, line]) =>
          line.includes("scripts/build-page/index.ts") &&
          !line.includes("--no-logo"),
      )
      .map(([name]) => name);
    assert.deepEqual(fetching.sort(), ["build", "postinstall"]);
    assert.deepEqual(
      commandsIn(everyFile()).filter(({ command }) =>
        scriptsRun(command).some((script) => fetching.includes(script)),
      ),
      [],
    );
  });

  test("never runs the Spin models, which run on the developer's machine only", () => {
    assert.deepEqual(
      commandsIn(everyFile()).filter(
        ({ command }) =>
          scriptsRun(command).includes("spec") ||
          /--spin-run|\bspin\b/.test(command),
      ),
      [],
    );
  });

  test("runs no tool through npx", () => {
    assert.deepEqual(
      commandsIn(everyFile()).filter(({ command }) =>
        /\bnpx\b|\bnpm exec\b/.test(command),
      ),
      [],
    );
  });

  test("leaves no credential behind in a checkout", () => {
    const checkouts = stepsIn(everyFile()).filter(({ step }) =>
      step.uses.startsWith("actions/checkout@"),
    );
    assert.ok(checkouts.length > 0);
    assert.deepEqual(
      checkouts
        .filter(({ step }) => step.settings["persist-credentials"] !== "false")
        .map(shown),
      [],
    );
  });

  test("installs the workflow linters before it lints the workflows, as the gate does", () => {
    const lints = (commands: ReadonlyArray<string>): boolean =>
      commands
        .flatMap(scriptsRun)
        .some((script) => LINTS_WORKFLOWS.includes(script));
    const linting = workflows().flatMap(({ file, jobs }) =>
      jobs
        .filter(({ steps }) => steps.some(({ commands }) => lints(commands)))
        .map((job) => ({ file, job })),
    );
    assert.deepEqual(
      linting.map(({ file }) => file),
      [CI, PUBLISH],
    );
    for (const { file, job } of linting) {
      const installed = job.steps.findIndex(({ uses }) => uses === LINTERS);
      const linted = job.steps.findIndex(({ commands }) => lints(commands));
      assert.ok(installed >= 0 && installed < linted, `${file}, ${job.id}`);
    }
  });
});
