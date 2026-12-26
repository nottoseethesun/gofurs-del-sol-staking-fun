/**
 * What the measure of the tests says, in words: the figure the gate
 * holds to its floor, and, file by file, the lines that never ran.
 *
 * @module
 */
import { relative, sep } from "node:path";
import type { CoverageMap, FileCoverage } from "istanbul-lib-coverage";

/** How much of something the tests ran. */
export interface Share {
  readonly total: number;
  readonly ran: number;
}

/** One file, as the report names it. */
export interface FileFigures {
  /** Its path from the repository's root, with forward slashes. */
  readonly file: string;
  readonly lines: Share;
  /** The lines that never ran, in order. */
  readonly neverRan: ReadonlyArray<number>;
  readonly branches: Share;
  /** The lines that hold a branch no test took, in order. */
  readonly notTaken: ReadonlyArray<number>;
}

/** What the tests ran of the whole. */
export interface Figures {
  readonly lines: Share;
  readonly branches: Share;
  /** Each file, the one with the most lines that never ran first. */
  readonly files: ReadonlyArray<FileFigures>;
}

/**
 * Says whether a share reaches a floor. The two are compared as whole
 * numbers: 79.999% is under a floor of 80.
 *
 * @param share - The share.
 * @param floor - The least it may be, in percent.
 * @returns Whether it does. A share of nothing does.
 */
export function reaches(share: Share, floor: number): boolean {
  return share.ran * 100 >= floor * share.total;
}

/**
 * Writes a share in percent, rounded down. So a share under a floor is
 * never written as the floor.
 *
 * @param share - The share.
 * @returns Such as `81.94%`.
 */
export function percentText(share: Share): string {
  const part = share.total === 0 ? 1 : share.ran / share.total;
  return `${(Math.floor(part * 10_000) / 100).toFixed(2)}%`;
}

/**
 * Writes line numbers, runs of them as one.
 *
 * @param numbers - The numbers, in order.
 * @returns Such as `12, 14-19`.
 */
export function linesText(numbers: ReadonlyArray<number>): string {
  const runs: Array<{ first: number; last: number }> = [];
  for (const number of numbers) {
    const run = runs.at(-1);
    if (run !== undefined && number === run.last + 1) {
      run.last = number;
    } else {
      runs.push({ first: number, last: number });
    }
  }
  return runs
    .map(({ first, last }) =>
      first === last ? `${first}` : `${first}-${last}`,
    )
    .join(", ");
}

/**
 * Reads one file's figures.
 *
 * @param file - Its path from the repository's root.
 * @param coverage - What the tests ran of it.
 * @returns Its figures.
 */
function figuresIn(file: string, coverage: FileCoverage): FileFigures {
  const { lines, branches } = coverage.toSummary().data;
  const byLine = Object.entries(coverage.getBranchCoverageByLine());
  return {
    file,
    lines: { total: lines.total, ran: lines.covered },
    neverRan: coverage.getUncoveredLines().map(Number),
    branches: { total: branches.total, ran: branches.covered },
    notTaken: byLine
      .filter(([, { covered, total }]) => covered < total)
      .map(([line]) => Number(line)),
  };
}

/**
 * Reads the figures of the whole, and of each file.
 *
 * @param map - What the tests ran.
 * @param root - The repository's root directory.
 * @returns The figures.
 */
export function figuresOf(map: CoverageMap, root: string): Figures {
  const files = map
    .files()
    .map((path) =>
      figuresIn(
        relative(root, path).split(sep).join("/"),
        map.fileCoverageFor(path),
      ),
    )
    .sort(
      (a, b) =>
        b.neverRan.length - a.neverRan.length || a.file.localeCompare(b.file),
    );
  const { lines, branches } = map.getCoverageSummary().data;
  return {
    lines: { total: lines.total, ran: lines.covered },
    branches: { total: branches.total, ran: branches.covered },
    files,
  };
}

/**
 * Writes the figure of the whole, for the log.
 *
 * @param figures - The figures.
 * @param floor - The least share of the lines the tests must run, in
 *   percent.
 * @returns The line, without its tag.
 */
export function wholeText(figures: Figures, floor: number): string {
  const { lines, branches, files } = figures;
  const verdict = reaches(lines, floor)
    ? `the least is ${floor}%`
    : `UNDER THE LEAST, ${floor}%`;
  return (
    `the tests ran ${percentText(lines)} of the lines (` +
    `${lines.ran.toLocaleString("en-US")} of ` +
    `${lines.total.toLocaleString("en-US")}, in ${files.length} files), ` +
    `${verdict}; and took ${percentText(branches)} of the branches`
  );
}

/**
 * Writes the report: the figure of the whole, then each file that has
 * a line that never ran, or a branch that no test took.
 *
 * @param figures - The figures.
 * @param floor - The least share of the lines, in percent.
 * @returns The report's text.
 */
export function reportText(figures: Figures, floor: number): string {
  const short = figures.files.filter(
    ({ neverRan, notTaken }) => neverRan.length > 0 || notTaken.length > 0,
  );
  const rows = short.flatMap(({ file, lines, neverRan, notTaken }) => [
    "",
    `${file}: ${percentText(lines)} of its ${lines.total} lines`,
    ...(neverRan.length === 0 ? [] : [`  never ran: ${linesText(neverRan)}`]),
    ...(notTaken.length === 0
      ? []
      : [`  a branch not taken, at: ${linesText(notTaken)}`]),
  ]);
  return (
    [
      `As a whole, ${wholeText(figures, floor)}.`,
      `Of ${figures.files.length} files, ` +
        `${figures.files.length - short.length} ran whole. The rest are ` +
        "below, the one with the most lines that never ran first.",
      ...rows,
    ].join("\n") + "\n"
  );
}
