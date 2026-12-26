/**
 * Tests of whose desktop gets the app's icon
 * (`lib/desktop-icon/owner.ts`). An install through `sudo` runs as
 * root. The icon is then made by a second process, which runs as the
 * person who typed it and is given none of root's own paths.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { iconOwner, personsEnvironment } from "../lib/desktop-icon/owner.ts";

describe("whose desktop gets the icon", () => {
  test("is that of the account that runs the install", () => {
    const own = { kind: "this-account" };
    assert.deepEqual(iconOwner(1000, {}), own);
    assert.deepEqual(
      iconOwner(1000, { SUDO_UID: "1001", SUDO_GID: "1001" }),
      own,
    );
  });

  test("is that of the account on Windows, where accounts have no number", () => {
    assert.deepEqual(iconOwner(undefined, {}), { kind: "this-account" });
  });

  test("is that of the person who ran sudo, when root runs it", () => {
    assert.deepEqual(iconOwner(0, { SUDO_UID: "1000", SUDO_GID: "1002" }), {
      kind: "person",
      uid: 1000,
      gid: 1002,
    });
  });

  test("is nobody's, when root runs it and no person is known", () => {
    for (const environment of [
      {},
      { SUDO_UID: "1000" },
      { SUDO_GID: "1000" },
      { SUDO_UID: "0", SUDO_GID: "0" },
      { SUDO_UID: "0", SUDO_GID: "1000" },
      { SUDO_UID: "1000", SUDO_GID: "0" },
      { SUDO_UID: "-1", SUDO_GID: "1000" },
      { SUDO_UID: "1000 ", SUDO_GID: "1000" },
      { SUDO_UID: "0x3e8", SUDO_GID: "1000" },
      { SUDO_UID: "", SUDO_GID: "" },
    ]) {
      assert.deepEqual(
        iconOwner(0, environment),
        { kind: "nobody" },
        JSON.stringify(environment),
      );
    }
  });
});

describe("the environment of the process that makes a person's icon", () => {
  /** What root's process has, under `sudo`. */
  const ROOTS = {
    PATH: "/usr/bin:/bin",
    LANG: "de_DE.UTF-8",
    npm_config_global: "true",
    npm_config_global_prefix: "/usr",
    HOME: "/root",
    USER: "root",
    LOGNAME: "root",
    MAIL: "/var/mail/root",
    SHELL: "/bin/bash",
    TMPDIR: "/root/tmp",
    SUDO_UID: "1000",
    SUDO_GID: "1000",
    SUDO_USER: "made-up",
    SUDO_COMMAND: "/usr/bin/npm install",
    XDG_RUNTIME_DIR: "/run/user/0",
    XDG_DATA_HOME: "/root/.local/share",
    DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/0/bus",
  };

  /** What of it is no path and no name of root's. */
  const KEPT = {
    PATH: "/usr/bin:/bin",
    LANG: "de_DE.UTF-8",
    npm_config_global: "true",
    npm_config_global_prefix: "/usr",
  };

  test("has nothing that names a folder or an account of root's", () => {
    assert.deepEqual(
      personsEnvironment(1000, ROOTS, () => false),
      KEPT,
    );
  });

  test("says where the person's desktop session listens, when one is open", () => {
    const asked: Array<string> = [];
    const environment = personsEnvironment(1000, ROOTS, (path) => {
      asked.push(path);
      return true;
    });
    assert.deepEqual(asked, ["/run/user/1000/bus"]);
    assert.deepEqual(environment, {
      ...KEPT,
      XDG_RUNTIME_DIR: "/run/user/1000",
      DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus",
    });
  });

  test("leaves the process's own environment as it is", () => {
    const own = { ...ROOTS };
    personsEnvironment(1000, own, () => true);
    assert.deepEqual(own, ROOTS);
  });
});
