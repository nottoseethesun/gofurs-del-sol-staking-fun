/**
 * Tests of what each GitHub Actions workflow of this repository does,
 * read as text against what the CI rules promise of it
 * (docs/claude/CLAUDE-CI.md, "What Runs on the Remote"): when it runs,
 * and what it runs. `ci.yml` runs the gate. `security-audit.yml` runs
 * the gate's audits, each as a job of its own. `pages.yml` builds and
 * deploys the site. `publish.yml` stages a release on npm, and no
 * workflow publishes one: the owner approves it.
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
import type { Step } from "./helpers/scripts-workflows.ts";

/** The folder the workflows are in. */
const WORKFLOWS = ".github/workflows/";

/** The workflow that runs the gate. */
const CI = `${WORKFLOWS}ci.yml`;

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
    const run = commandsIn([CI, SECURITY_AUDIT].map(workflowOf));
    assert.ok(run.length > 0);
    assert.deepEqual(
      run.filter(
        ({ command }) =>
          command !== INSTALL && !/^npm run [\w:-]+$/.test(command),
      ),
      [],
    );
  });

  test("run the gate in ci.yml, without the Spin models", () => {
    const [job, ...more] = workflowOf(CI).jobs;
    assert.deepEqual(more, []);
    assert.deepEqual(
      job?.steps.flatMap(({ commands }) => commands),
      [INSTALL, GATE],
    );
    const gate = (npmScripts()["check:ci"] ?? "").split(" ");
    assert.ok(gate.includes("lint") && gate.includes("audit"));
    assert.ok(!gate.some((word) => word.includes("spec")));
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
      ...SITE_FILES.map(({ from }) => `app/staking/ui/${from}`),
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
   * Reads the steps of the workflow's one job.
   *
   * @returns Each step, in order.
   */
  function steps(): ReadonlyArray<Step> {
    const [job, ...more] = workflowOf(PUBLISH).jobs;
    assert.deepEqual(more, []);
    return job?.steps ?? [];
  }

  test("runs when a release is published, and on nothing else", () => {
    assert.deepEqual(startsOf(PUBLISH), { release: ["types: [published]"] });
  });

  test("checks out the release's own tag", () => {
    const checkouts = steps().filter(({ uses }) =>
      uses.startsWith("actions/checkout@"),
    );
    assert.deepEqual(
      checkouts.map(({ settings }) => settings.ref),
      ["${{ github.event.release.tag_name }}"],
    );
  });

  test("stages the package only after it has installed and the gate has passed", () => {
    const commands = steps().flatMap((step) => step.commands);
    const installed = commands.indexOf(INSTALL);
    const checked = commands.indexOf(GATE);
    const staged = commands.findIndex((command) =>
      command.startsWith("npm stage publish"),
    );
    assert.ok(installed >= 0 && installed < checked && checked < staged);
  });

  test("stages it with its provenance, the public record of what built it", () => {
    const staging = steps()
      .flatMap((step) => step.commands)
      .filter((command) => command.startsWith("npm stage "));
    assert.equal(staging.length, 1);
    assert.match(staging[0] ?? "", /^npm stage publish .*--provenance\b/);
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
