/**
 * A stand-in for npm's registry, which holds one package: this copy of
 * the app. For any other package it sends npm on to the real registry.
 *
 * With it the install test types the README's command as it stands,
 * before a release holds this copy. The package's file in place of its
 * name would not do. npm lets a package's install steps run by the name
 * that the package has in a registry (`--allow-scripts`), and knows a
 * file by its path alone.
 *
 * @module
 */
import { createHash } from "node:crypto";

/** The app's package, as `npm pack` made it. */
export interface PackedApp {
  /** What its `package.json` says. */
  readonly manifest: {
    readonly name: string;
    readonly version: string;
    readonly [field: string]: unknown;
  };
  /** The package itself. */
  readonly bytes: Uint8Array;
}

/** How the stand-in answers a request. */
export interface RegistryAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | Uint8Array;
}

/** Where the stand-in and the real registry are. */
export interface Registries {
  /** The stand-in's address, as npm in the container knows it. */
  readonly standIn: string;
  /** The real registry's address. */
  readonly real: string;
}

/**
 * Builds what answers npm.
 *
 * @param app - The app's package.
 * @param registries - Both addresses, without a slash at the end.
 * @returns What answers a request for a path.
 */
export function standInRegistry(
  { manifest, bytes }: PackedApp,
  { standIn, real }: Registries,
): (path: string) => RegistryAnswer {
  const { name, version } = manifest;
  const file = `/${name}/-/${name}-${version}.tgz`;
  const integrity = createHash("sha512").update(bytes).digest("base64");
  const document = JSON.stringify({
    name,
    "dist-tags": { latest: version },
    versions: {
      [version]: {
        ...manifest,
        dist: {
          tarball: `${standIn}${file}`,
          integrity: `sha512-${integrity}`,
        },
      },
    },
  });
  return (path): RegistryAnswer => {
    if (path === `/${name}`) {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: document,
      };
    }
    if (path === file) {
      return {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
        body: bytes,
      };
    }
    /*- 307 keeps the request as it is, whatever its method. */
    return { status: 307, headers: { location: `${real}${path}` }, body: "" };
  };
}
