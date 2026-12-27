/**
 * The Linux systems that the install test puts the app on. Each is an
 * image of LXD's, from which a brand-new container starts.
 *
 * The README sorts Linux by how a system installs its packages, and has
 * a list of steps for each family: Debian's, by `apt`, and Red Hat's, by
 * `dnf`. Ubuntu stands for the first. Red Hat offers two systems that a
 * person installs so, and each of them has one here:
 *
 * | Red Hat's own                  | Here                             |
 * | ------------------------------ | -------------------------------- |
 * | Red Hat Enterprise Linux 9     | AlmaLinux 9, a free system made  |
 * |                                | to run whatever that one runs    |
 * | CentOS Stream 10, which goes   | Itself                           |
 * | just ahead of Red Hat          |                                  |
 * | Enterprise Linux 10            |                                  |
 *
 * A run tries each unless one is asked for. A system must be there and
 * have booted within seconds, or it is not used. LXD keeps what it has
 * downloaded on this computer, and downloads a system again only once
 * there is a newer image of it. `docs/architecture.md` names the systems
 * too, and a test holds it to these.
 *
 * @module
 */
import { IMAGE } from "crypto-price-fetchers/lib/lxd-system-test";

/** A family of Linux systems, as the README sorts them. */
export type Family = "debian" | "redhat";

/** A Linux system. */
export interface LinuxSystem {
  /** Its name and version, as the test tells them. */
  readonly title: string;
  /** Whose steps in the README are for it. */
  readonly family: Family;
  /** The program that shows a terminal's window on its desktop. */
  readonly terminal: string;
  /** The image that LXD starts it from. */
  readonly image: string;
}

/** The names that the command knows the systems by. */
export const SYSTEM_NAMES = ["ubuntu", "almalinux", "centos"] as const;

/** The name of a system. */
export type SystemName = (typeof SYSTEM_NAMES)[number];

/** The systems. Red Hat's have cloud-init in their images, as Ubuntu has. */
export const SYSTEMS: Readonly<Record<SystemName, LinuxSystem>> = {
  ubuntu: {
    title: "Ubuntu 24.04",
    family: "debian",
    terminal: "gnome-terminal",
    image: IMAGE,
  },
  almalinux: {
    title: "AlmaLinux 9",
    family: "redhat",
    terminal: "gnome-terminal",
    image: "images:almalinux/9/cloud",
  },
  centos: {
    title: "CentOS Stream 10",
    family: "redhat",
    terminal: "ptyxis",
    image: "images:centos/10-Stream/cloud",
  },
};
