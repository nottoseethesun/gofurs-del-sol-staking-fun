/**
 * The two files of the project's latest GitHub release, downloaded on
 * the new computer. A person downloads them in their browser, from the
 * release's page. The test asks GitHub for the release, and takes both
 * from the addresses it gives, by `curl`.
 *
 * It is for `--published` alone. Else the test brings this copy's own
 * two files, made as a release's are (`index.ts`).
 *
 * @module
 */
import { APP_PACKAGE } from "../../lib/app-name.ts";
import { isRecord } from "../../lib/is-record.ts";
import { InstallFault } from "./computer.ts";
import type { Trial } from "./trial.ts";

/**
 * The address of either file, less its name's beginning. An address goes
 * into a text that is typed, so it has nothing in it that a shell reads
 * as more than text.
 */
const ADDRESS = /^https:\/\/github\.com\/[\w./-]+\.tar\.gz(?:\.sha256)?$/;

/**
 * Finds the two files among a release's.
 *
 * @param answer - What GitHub said of the release.
 * @returns The address of each that is there.
 */
function addressesIn(answer: string): ReadonlyArray<string> {
  const release: unknown = JSON.parse(answer);
  const files: ReadonlyArray<unknown> =
    isRecord(release) && Array.isArray(release.assets) ? release.assets : [];
  return files.flatMap((file) => {
    const address = isRecord(file) ? file.browser_download_url : undefined;
    return typeof address === "string" &&
      ADDRESS.test(address) &&
      address.includes(`/${APP_PACKAGE}-`)
      ? [address]
      : [];
  });
}

/**
 * Downloads both files of the latest release.
 *
 * @param trial - The test's parts.
 * @param latestRelease - Where GitHub tells of the latest release.
 * @param folder - The folder they are downloaded to.
 * @throws {InstallFault} When there is no release, or it has not both.
 */
export async function downloadLatest(
  { computer }: Trial,
  latestRelease: string,
  folder: string,
): Promise<void> {
  const answer = await computer.type(
    "asking GitHub for the latest release",
    `curl --silent --show-error --fail '${latestRelease}'`,
  );
  const addresses = addressesIn(answer);
  if (addresses.length !== 2) {
    throw new InstallFault(
      "the latest release must have a tarball and the file with its hash, " +
        `and has ${addresses.length} such files`,
    );
  }
  await computer.type(
    "downloading its two files",
    "curl --silent --show-error --fail --location --remote-name-all \\\n" +
      addresses.map((address) => `  '${address}'`).join(" \\\n"),
    { folder },
  );
}
