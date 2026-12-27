/**
 * Starts a brand-new container of one of the install test's systems, and
 * waits until it has booted.
 *
 * One of Ubuntu is started by `crypto-price-fetchers`, whose step for it
 * knows that image alone. One of another system is started here in the
 * same way. Its image has cloud-init, the program that sets a system up
 * at its first boot, as Ubuntu's has. It is told to make the person's
 * account under the name that Ubuntu's has, since the steps for LXD of
 * `crypto-price-fetchers` go by that name and its home folder.
 *
 * @module
 */
import { IMAGE } from "crypto-price-fetchers/lib/lxd-system-test";
import { ACCOUNT } from "./person.ts";
import type { LinuxSystem } from "./systems.ts";

/** What starts a container. */
export interface LaunchSteps {
  /** Starts one of Ubuntu, and waits until it has booted. */
  readonly launchUbuntu: (container: string) => Promise<void>;
  /** Runs `lxc`, and throws when it fails, with the step's name. */
  readonly mustLxc: (
    step: string,
    args: ReadonlyArray<string>,
  ) => Promise<unknown>;
}

/**
 * What cloud-init does at the first boot. The README's steps unpack a
 * release by `tar`, and the test itself this copy of the app. Every
 * desktop has it, and some of LXD's images do not.
 */
const FIRST_BOOT = `#cloud-config
user:
  name: ${ACCOUNT}
runcmd:
  - command -v tar || dnf install -y tar
`;

/**
 * Starts a container of a system, and waits until it has booted.
 *
 * @param container - The container's name.
 * @param system - The system.
 * @param steps - What starts it.
 * @throws {Error} When a step fails, with the last lines it wrote.
 */
export async function launchSystem(
  container: string,
  { image }: LinuxSystem,
  { launchUbuntu, mustLxc }: LaunchSteps,
): Promise<void> {
  if (image === IMAGE) {
    await launchUbuntu(container);
    return;
  }
  await mustLxc("Launching the container", [
    "launch",
    image,
    container,
    "--config",
    `cloud-init.user-data=${FIRST_BOOT}`,
  ]);
  await mustLxc("Waiting for the container to boot", [
    "exec",
    container,
    "--",
    "cloud-init",
    "status",
    "--wait",
  ]);
}
