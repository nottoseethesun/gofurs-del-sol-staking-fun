/**
 * Whose desktop gets the icon.
 *
 * On Linux the folder for global packages belongs to the system, so the
 * app is installed with `sudo`, and the install runs as root. The icon
 * belongs on the desktop of the person who typed that. Root never
 * writes into a person's folders. The icon is made by a second process,
 * which runs as that person.
 *
 * `sudo` says who that is, by the account's number. The second process
 * finds the person's home folder by it. It is given none of the paths
 * that are root's, and is told where the person's desktop session
 * listens, if one is open.
 *
 * @module
 */

/** Whose desktop gets the icon. */
export type IconOwner =
  /** The account this process runs as. */
  | { readonly kind: "this-account" }
  /** The person who ran `sudo`, by the account's numbers. */
  | { readonly kind: "person"; readonly uid: number; readonly gid: number }
  /** Nobody known: root runs this, and not through `sudo`. */
  | { readonly kind: "nobody" };

/** A process's environment. */
type Environment = Readonly<Record<string, string | undefined>>;

/**
 * Reads the number of an account or a group that is not root's.
 *
 * @param text - The number, as `sudo` writes it.
 * @returns The number, or `null` when it is none, or root's.
 */
function accountNumber(text: string | undefined): number | null {
  return text !== undefined && /^[1-9]\d{0,9}$/.test(text)
    ? Number(text)
    : null;
}

/**
 * Finds whose desktop gets the icon.
 *
 * @param uid - The number of the account this process runs as;
 *   `undefined` on Windows, which has none.
 * @param environment - This process's environment.
 * @returns The owner.
 */
export function iconOwner(
  uid: number | undefined,
  environment: Environment,
): IconOwner {
  if (uid !== 0) {
    return { kind: "this-account" };
  }
  const person = accountNumber(environment["SUDO_UID"]);
  const group = accountNumber(environment["SUDO_GID"]);
  return person === null || group === null
    ? { kind: "nobody" }
    : { kind: "person", uid: person, gid: group };
}

/** What names a folder or an account of root's, and is left out. */
const ROOTS_OWN =
  /^(HOME|USER|LOGNAME|MAIL|SHELL|TMPDIR|SUDO_.*|XDG_.*|DBUS_.*)$/;

/**
 * The environment of the process that makes the icon as the person who
 * ran `sudo`. Without `HOME`, Node looks up the home folder of the
 * account it runs as.
 *
 * @param uid - The person's account number.
 * @param environment - This process's environment.
 * @param isThere - Whether a path exists.
 * @returns The environment.
 */
export function personsEnvironment(
  uid: number,
  environment: Environment,
  isThere: (path: string) => boolean,
): Record<string, string | undefined> {
  const kept = Object.fromEntries(
    Object.entries(environment).filter(([name]) => !ROOTS_OWN.test(name)),
  );
  const session = `/run/user/${uid}`;
  const bus = `${session}/bus`;
  return isThere(bus)
    ? {
        ...kept,
        XDG_RUNTIME_DIR: session,
        DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}`,
      }
    : kept;
}
