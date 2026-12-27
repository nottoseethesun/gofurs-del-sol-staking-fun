/**
 * Tests of what each GitHub Actions workflow of this repository does,
 * read as text against what the CI rules promise of it
 * (docs/claude/CLAUDE-CI.md, "What Runs on the Remote"): when it runs,
 * and what it runs. `ci.yml` runs the gate, and beside it the install
 * test on Ubuntu. `install-test.yml` runs that test on the other
 * systems, when started by hand. `security-audit.yml` runs the gate's
 * audits, each as a job of its own. `pages.yml` builds and deploys the
 * site. `publish.yml` stages a release on npm, and no workflow publishes
 * one: the owner approves it. It also adds the download to a release on
 * GitHub, and no workflow makes such a release.
 *
 * No workflow is run and nothing is fetched. The rules every workflow
 * keeps are tested in `workflows.test.ts`.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { posix } from "node:path";
import { SITE_FILES } from "../scripts/build-pages-site/site.ts";
import {
  SYSTEM_NAMES,
  type SystemName,
} from "../scripts/test-install/systems.ts";
import { npmScripts, repositoryList } from "./helpers/scripts-repository.ts";
import {
  commandsIn,
  everyFile,
  listed,
  scriptsRun,
  textsUnder,
  triggersOf,
  workflowOf,
} from "./helpers/scripts-workflows.ts";
import type { Job } from "./helpers/scripts-workflows.ts";

/** The folder the workflows are in. */
const WORKFLOWS = ".github/workflows/";

/** The workflow that runs the gate. */
const CI = `${WORKFLOWS}ci.yml`;

/** The workflow that tries the install on the systems `ci.yml` leaves out. */
const INSTALL_ELSEWHERE = `${WORKFLOWS}install-test.yml`;

/** The workflow that runs each audit as a job of its own. */
const SECURITY_AUDIT = `${WORKFLOWS}security-audit.yml`;

/** The workflow that publishes the site. */
const PAGES = `${WORKFLOWS}pages.yml`;

/** The workflow that stages a release. */
const PUBLISH = `${WORKFLOWS}publish.yml`;

/** The one way a workflow installs. */
const INSTALL = "npm ci --ignore-scripts";

/** The command that runs the gate without the Spin models. */
const GATE = "npm run check:ci";

/** The system that the install is tried on for each pull request. */
const REQUIRED: SystemName = "ubuntu";

/** The command that installs the app on new computers of that system. */
const INSTALL_TEST = `npm run test-install -- --system ${REQUIRED}`;

/** The same command, on the system that a job is for. */
const INSTALL_TEST_ELSEWHERE = 'npm run test-install -- --system "$SYSTEM"';

/**
 * Reads what starts a workflow.
 *
 * @param file - The workflow's file.
 * @returns What is written under each event, by the event's name.
 */
function startsOf(file: string): Record<string, Array<string>> {
  return Object.fromEntries(
    Object.entries(triggersOf(workflowOf(file))).map(([event, lines]) => [
      event,
      textsUnder(lines),
    ]),
  );
}

describe("ci.yml and security-audit.yml", () => {
  test("run on a pull request to main, on a push to main, and when started by hand", () => {
    for (const file of [CI, SECURITY_AUDIT]) {
      assert.deepEqual(
        startsOf(file),
        {
          pull_request: ["branches: [main]"],
          push: ["branches: [main]"],
          workflow_dispatch: [],
        },
        file,
      );
    }
  });

  test("call an npm script in every step that runs a command, never a tool by its own name", () => {
    const run = commandsIn(
      [CI, SECURITY_AUDIT, INSTALL_ELSEWHERE].map(workflowOf),
    );
    assert.ok(run.length > 0);
    const known = [INSTALL, INSTALL_TEST, INSTALL_TEST_ELSEWHERE];
    assert.deepEqual(
      run.filter(
        ({ command }) =>
          !known.includes(command) && !/^npm run [\w:-]+$/.test(command),
      ),
      [],
    );
  });

  test("run the gate in ci.yml, without the Spin models, and beside it the install test on Ubuntu alone", () => {
    assert.deepEqual(
      workflowOf(CI).jobs.map(({ id, steps }) => [
        id,
        steps.flatMap(({ commands }) => commands),
      ]),
      [
        ["check", [INSTALL, GATE]],
        ["install-test", [INSTALL, INSTALL_TEST]],
      ],
    );
    const gate = (npmScripts()["check:ci"] ?? "").split(" ");
    assert.ok(gate.includes("lint") && gate.includes("audit"));
    assert.ok(!gate.some((word) => word.includes("spec")));
  });

  test("set LXD up before the install test, which cannot run without it", () => {
    const job = workflowOf(CI).jobs.find(({ id }) => id === "install-test");
    const steps = job?.steps ?? [];
    const setUp = steps.findIndex(({ uses }) =>
      uses.startsWith("canonical/setup-lxd@"),
    );
    const tested = steps.findIndex(({ commands }) =>
      commands.includes(INSTALL_TEST),
    );
    assert.ok(setUp >= 0 && setUp < tested);
    assert.equal(job?.keys.needs, undefined, "it waits for no other job");
  });

  test("run the gate's four audits in security-audit.yml, each as a job of its own", () => {
    const run = workflowOf(SECURITY_AUDIT).jobs.map(({ steps }) =>
      steps.flatMap(({ commands }) => commands),
    );
    for (const commands of run) {
      assert.equal(commands.length, 2);
      assert.equal(commands[0], INSTALL);
    }
    const audits = run.flatMap((commands) => scriptsRun(commands[1] ?? ""));
    const inGate = (npmScripts().audit ?? "")
      .split(" ")
      .filter((word) => word.startsWith("audit:"));
    assert.equal(audits.length, 4);
    assert.deepEqual(audits.sort(), inGate.sort());
  });
});

describe("install-test.yml", () => {
  test("runs when started by hand, and on nothing else, so no pull request waits for it", () => {
    assert.deepEqual(startsOf(INSTALL_ELSEWHERE), { workflow_dispatch: [] });
  });

  test("tries each system that ci.yml leaves out, in a job of its own, and none ends another", () => {
    const lines = textsUnder(workflowOf(INSTALL_ELSEWHERE).top);
    const others = SYSTEM_NAMES.filter((name) => name !== REQUIRED);
    for (const line of [
      `system: [${others.join(", ")}]`,
      "SYSTEM: ${{ matrix.system }}",
      "fail-fast: false",
    ]) {
      assert.ok(lines.includes(line), `install-test.yml has: ${line}`);
    }
  });

  test("goes the same steps as the install test of ci.yml, but for the system", () => {
    const [job, ...more] = workflowOf(INSTALL_ELSEWHERE).jobs;
    const inCi = workflowOf(CI).jobs.find(({ id }) => id === job?.id);
    assert.ok(job !== undefined && inCi !== undefined && more.length === 0);
    assert.deepEqual(
      job.steps.map((step) => ({
        ...step,
        commands: step.commands.map((command) =>
          command === INSTALL_TEST_ELSEWHERE ? INSTALL_TEST : command,
        ),
      })),
      inCi.steps,
    );
  });
});

describe("pages.yml", () => {
  /**
   * Reads the paths a push must change for the workflow to run.
   *
   * @returns Each path, as written.
   */
  function watched(): Array<string> {
    const push = triggersOf(workflowOf(PAGES)).push ?? [];
    const paths = push.find(({ text }) => text === "paths:");
    assert.ok(paths !== undefined, "a push is held to paths");
    return listed(paths.under);
  }

  test("runs on a push to main, and when started by hand", () => {
    const starts = startsOf(PAGES);
    assert.deepEqual(Object.keys(starts).sort(), ["push", "workflow_dispatch"]);
    assert.ok(starts.push?.includes("branches: [main]"));
    assert.deepEqual(starts.workflow_dispatch, []);
  });

  test("watches each file the site is built from, the builder, and itself", () => {
    const paths = watched();
    const needed = [
      ...SITE_FILES.map(({ from }) => from),
      ...repositoryList().filter((file) =>
        file.startsWith("scripts/build-pages-site/"),
      ),
      PAGES,
    ];
    assert.ok(needed.length > SITE_FILES.length + 1);
    assert.deepEqual(
      needed.filter(
        (file) => !paths.some((path) => posix.matchesGlob(file, path)),
      ),
      [],
    );
  });

  test("watches no path that names nothing", () => {
    const files = repositoryList();
    assert.deepEqual(
      watched().filter(
        (path) => !files.some((file) => posix.matchesGlob(file, path)),
      ),
      [],
    );
  });

  test("builds the site with npm run build:pages, and uploads the folder it is built into", () => {
    const build = workflowOf(PAGES).jobs.find(({ id }) => id === "build");
    const steps = build?.steps ?? [];
    assert.deepEqual(
      steps.flatMap(({ commands }) => commands),
      [INSTALL, "npm run build:pages"],
    );
    const built = steps.findIndex(({ commands }) =>
      commands.includes("npm run build:pages"),
    );
    const uploaded = steps.findIndex(({ uses }) =>
      uses.startsWith("actions/upload-pages-artifact@"),
    );
    assert.ok(built >= 0 && built < uploaded);
    assert.equal(steps[uploaded]?.settings.path, "_site");
  });

  test("deploys in a job of its own, once the site is built, which runs no command", () => {
    const deploy = workflowOf(PAGES).jobs.find(({ id }) => id === "deploy");
    assert.ok(deploy !== undefined);
    assert.equal(deploy.keys.needs, "build");
    assert.deepEqual(
      deploy.steps.map(({ uses, commands }) => [uses.split("@")[0], commands]),
      [["actions/deploy-pages", []]],
    );
  });
});

describe("publish.yml", () => {
  /**
   * Reads one of the workflow's jobs.
   *
   * @param id - The job.
   * @returns The job.
   */
  function jobOf(id: "check" | "stage" | "attach"): Job {
    const { jobs } = workflowOf(PUBLISH);
    assert.deepEqual(
      jobs.map((job) => job.id),
      ["check", "stage", "attach"],
    );
    const found = jobs.find((job) => job.id === id);
    assert.ok(found !== undefined);
    return found;
  }

  /**
   * Lists what a job runs, in order.
   *
   * @param job - The job.
   * @returns The commands of its steps.
   */
  function commandsOf({ steps }: Job): Array<string> {
    return steps.flatMap(({ commands }) => commands);
  }

  test("runs when a release is published, and on nothing else", () => {
    assert.deepEqual(startsOf(PUBLISH), { release: ["types: [published]"] });
  });

  test("checks, stages and attaches the release's own commit, which its provenance names, and never the tag by name", () => {
    for (const id of ["check", "stage", "attach"] as const) {
      const checkouts = jobOf(id).steps.filter(({ uses }) =>
        uses.startsWith("actions/checkout@"),
      );
      assert.deepEqual(
        checkouts.map(({ settings }) => settings.ref),
        ["${{ github.sha }}"],
        id,
      );
    }
  });

  test("runs the gate, with the linters it needs, in a job that can ask for no token", () => {
    const job = jobOf("check");
    const commands = commandsOf(job);
    const installed = commands.indexOf(INSTALL);
    assert.ok(installed >= 0 && installed < commands.indexOf(GATE));
    assert.deepEqual(job.permissions, ["contents: read"]);
  });

  test("stages the package once the gate has passed, with its provenance, the public record of what built it", () => {
    const job = jobOf("stage");
    assert.equal(job.keys.needs, "check");
    assert.match(
      commandsOf(job).at(-1) ?? "",
      /^npm stage publish .*--provenance\b/,
    );
  });

  test("runs nothing beside npm's token but the install and the staging", () => {
    const { steps } = jobOf("stage");
    assert.deepEqual(
      steps.map(({ uses, commands }) =>
        uses === "" ? commands[0]?.split(" --")[0] : uses.split("@")[0],
      ),
      ["actions/checkout", "actions/setup-node", "npm ci", "npm stage publish"],
    );
    assert.ok(steps.every(({ commands }) => commands.length <= 1));
  });

  test("adds the download to the release once the gate has passed, whatever comes of the staging", () => {
    const job = jobOf("attach");
    assert.equal(job.keys.needs, "check");
    assert.deepEqual(commandsOf(job), [
      INSTALL,
      'npm run build:release -- "$RUNNER_TEMP/release"',
      'gh release upload "$RELEASE_TAG" "$RUNNER_TEMP"/release/* --clobber',
    ]);
  });

  test("gives the token that may write to the releases to the step alone that adds the download", () => {
    const { top } = workflowOf(PUBLISH);
    const naming = textsUnder(top).filter((text) =>
      /\bGH_TOKEN\b|github\.token/.test(text),
    );
    assert.deepEqual(naming, ["GH_TOKEN: ${{ github.token }}"]);
    const { steps } = jobOf("attach");
    const last = steps.at(-1);
    assert.match(last?.commands[0] ?? "", /^gh /);
    assert.equal(last?.commands.length, 1);
  });
});

describe("a release on GitHub", () => {
  test("is made by no workflow: publish.yml alone touches one, and only adds files to it", () => {
    const touching = commandsIn(everyFile()).filter(({ command }) =>
      /\bgh release\b/.test(command),
    );
    assert.deepEqual(
      touching.map(({ file, command }) => [
        file,
        command.split(" ").slice(0, 3).join(" "),
      ]),
      [[PUBLISH, "gh release upload"]],
    );
  });
});

describe("a release on npm", () => {
  test("is published by no workflow", () => {
    assert.deepEqual(
      commandsIn(everyFile()).filter(({ command }) =>
        /\b(?:npm|pnpm|yarn) publish\b/.test(command),
      ),
      [],
    );
  });

  test("is staged by publish.yml alone, and approved by no workflow", () => {
    const staging = commandsIn(everyFile()).filter(({ command }) =>
      /\bnpm stage\b/.test(command),
    );
    assert.deepEqual(
      staging.map(({ file }) => file),
      [PUBLISH],
    );
    assert.match(staging[0]?.command ?? "", /^npm stage publish\b/);
  });

  test("needs no stored token: no workflow reads a secret", () => {
    for (const { file, top } of everyFile()) {
      assert.deepEqual(
        textsUnder(top).filter((text) =>
          /\bsecrets[.[]|^secrets:|NODE_AUTH_TOKEN|NPM_TOKEN/.test(text),
        ),
        [],
        file,
      );
    }
  });
});
