/**
 * Test helper: the repository's own files, for the tests that check
 * that the documents, the page's markup and the code hold together.
 *
 * Every read goes through `lib/storage/repository-files.ts`, the one
 * module that opens a path it is handed. A path here is given from the
 * repository's root, with forward slashes. Nothing is written.
 *
 * @module
 */
import { fileURLToPath } from "node:url";
import {
  folderReader,
  repositoryFiles,
} from "../../lib/storage/repository-files.ts";

/** The folders a walk of the repository never enters. */
const NOT_WALKED: ReadonlySet<string> = new Set(["node_modules", ".git"]);

/**
 * Finds the repository's root folder: two folders above this file.
 *
 * @returns The folder's path on the disk.
 */
function root(): string {
  return fileURLToPath(new URL("../../", import.meta.url));
}

/**
 * Reads one of the repository's files as text.
 *
 * @param file - The file, from the repository's root.
 * @returns Its text, read as UTF-8.
 * @throws {Error} When there is no such file.
 */
export function docsText(file: string): string {
  return new TextDecoder().decode(repositoryFiles(root()).read(file));
}

/**
 * Says what a path of the repository names.
 *
 * @param path - The path, from the repository's root.
 * @returns `"file"` or `"folder"`; `null` when nothing is there, or
 *   something else is, such as a link.
 */
export function docsPathKind(path: string): "file" | "folder" | null {
  const kind = folderReader(root()).state(path)?.kind;
  return kind === "file" || kind === "folder" ? kind : null;
}

/**
 * Finds the project's address on GitHub, from `package.json`.
 *
 * @returns Such as `https://github.com/owner/project`, with no slash
 *   at its end.
 * @throws {Error} When `package.json` names no GitHub repository.
 */
export function docsRepositoryAddress(): string {
  const manifest = JSON.parse(docsText("package.json")) as {
    readonly repository?: { readonly url?: unknown };
  };
  const url = String(manifest.repository?.url ?? "");
  const found =
    /^(?:git\+)?(https:\/\/github\.com\/[^/]+\/[^/]+?)(?:\.git)?$/.exec(url);
  if (found === null) {
    throw new Error(`package.json names no GitHub repository: "${url}"`);
  }
  return String(found[1]);
}

/**
 * Finds where GitHub Pages serves the project's site: the address
 * GitHub gives the pages of a repository.
 *
 * @returns Such as `https://owner.github.io/project/`.
 */
export function docsSiteAddress(): string {
  const [owner = "", project = ""] = new URL(docsRepositoryAddress()).pathname
    .split("/")
    .filter((part) => part !== "");
  return `https://${owner.toLowerCase()}.github.io/${project}/`;
}

/**
 * Lists the files one folder holds, without those of its subfolders.
 *
 * @param folder - The folder, from the repository's root.
 * @param ending - How a listed file's name ends, such as `.ts`.
 * @returns Each such file, from the repository's root, in name order.
 */
export function docsFilesIn(folder: string, ending: string): Array<string> {
  const reader = folderReader(root());
  return reader
    .names(folder)
    .filter((name) => name.endsWith(ending))
    .map((name) => `${folder}/${name}`)
    .filter((file) => reader.state(file)?.kind === "file")
    .sort();
}

/**
 * Walks the whole repository for the files of one kind. It follows no
 * link, and never enters `node_modules` or `.git`.
 *
 * @param ending - How a listed file's name ends, such as `.md`.
 * @returns Each such file, from the repository's root, in path order.
 */
export function docsFilesEverywhere(ending: string): Array<string> {
  const reader = folderReader(root());
  const found: Array<string> = [];
  const walk = (folder: string): void => {
    for (const name of reader.names(folder)) {
      const path = folder === "" ? name : `${folder}/${name}`;
      const kind = reader.state(path)?.kind;
      if (kind === "folder" && !NOT_WALKED.has(name)) {
        walk(path);
      } else if (kind === "file" && name.endsWith(ending)) {
        found.push(path);
      }
    }
  };
  walk("");
  return found.sort();
}
