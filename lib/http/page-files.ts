/**
 * A local app's page files, as its build wrote them into one folder: the
 * pages by their plain names, and each file that a page names under a
 * name with a fingerprint of its content (`lib/storage/fingerprints.ts`).
 * A file's address is its name in the folder. So a server that takes the
 * files from the disk by itself needs no rule to find one.
 *
 * A file that is fetched from elsewhere, such as a token's logo, is not
 * the app's own. It has its plain name in the folder. The fingerprint is
 * in its address alone, and is worked out here.
 *
 * What may be served is the app's own fixed list, in its
 * `server/app-files.ts`. So no path ever comes from a request, and
 * nothing else that is in the folder is given out.
 *
 * All of them are read as the app starts, and held in memory while it
 * runs. A build or an update can change the folder meanwhile. The app
 * then goes on with the page that it started with, so the page and its
 * server are always of one version.
 *
 * The app's own files are read again only when `readAgain` is called. The
 * app does so when `npm run build-and-start` tells it of a new build
 * (`lib/launcher/client-built.ts`). Only whoever works on the app runs that
 * command. The page can then be newer than its server, until that person
 * starts the app again. A fetched file stays as it was at the start: no
 * such build makes one, and the app has told the page its address by then.
 *
 * The files exist only once the app's build has run. An app's own npm
 * script starts it without building. So an app asks whether its page is
 * built as it starts. It refuses to start when the page is not built.
 *
 * @module
 */
import { readFile } from "node:fs/promises";
import { namesIn } from "../storage/build-file.ts";
import { fingerprintedName, isFingerprinted } from "../storage/fingerprints.ts";
import { UserError } from "../user-error.ts";
import type { PageFile } from "./page-handler.ts";

/** Where a page names something that is beside it. */
const NAMED = /\b(?:href|src)="\/?([^"/?#]+)"/g;

/** What a file holds. */
type Bytes = Uint8Array<ArrayBuffer>;

/** An app's page files, as they were when they were last read. */
export interface PageFiles {
  /**
   * The files, by the address that each is served at. It is one map for as
   * long as the app runs, with other entries once they were read again.
   */
  readonly served: ReadonlyMap<string, PageFile>;
  /**
   * Says where a file is served.
   *
   * @param plain - Its plain address, such as `/styles.css`.
   * @returns The address with the fingerprint; the plain one of a page,
   *   of a file that the folder does not have, and of a fetched one that
   *   cannot be read.
   */
  readonly addressOf: (plain: string) => string;
  /**
   * Gives one of the files.
   *
   * @param file - Its name in the folder.
   * @returns Its bytes.
   * @throws When it could not be read.
   */
  readonly read: (file: string) => Promise<Bytes>;
  /**
   * Tells whether the page is built: the folder has every page, and every
   * file that one of them names. A build that ran while they were read may
   * have removed a file that an earlier page names. So where one is
   * missing, they are all read once more. By then that build has written
   * every page.
   *
   * @returns `true` when a build had made them.
   * @throws When one of them is there, and cannot be read or finished.
   */
  readonly isBuilt: () => Promise<boolean>;
  /**
   * Reads the app's own files again, once a build has written them anew.
   * From then on the new ones are served. The fetched ones stay.
   *
   * @returns `true` when it did. It is `false` where the page is not built
   *   whole: the files that were read before then stay.
   * @throws When one of them is there, and cannot be read or finished. The
   *   files that were read before stay then too.
   */
  readonly readAgain: () => Promise<boolean>;
}

/** What one reading of the folder found. */
interface Reading {
  /** What each file holds, by its name in the folder. */
  readonly held: ReadonlyMap<string, Promise<Bytes>>;
  /** The files, by the address that each is served at. */
  readonly served: ReadonlyMap<string, PageFile>;
  /** Where each file is served, by its plain address. */
  readonly addresses: ReadonlyMap<string, string>;
}

/**
 * Tells whether a file's name fits what the file holds. A browser would
 * keep other content under that name for a year.
 *
 * @param name - The name.
 * @param plain - The file's plain name.
 * @param bytes - What it holds.
 * @returns `true` when it fits, and for a file that cannot be read:
 *   whoever asks for that one is told so.
 */
async function fits(
  name: string,
  plain: string,
  bytes: Promise<Bytes>,
): Promise<boolean> {
  const content = await bytes.catch(() => null);
  return content === null || name === fingerprintedName(plain, content);
}

/**
 * Works out where a file that is fetched from elsewhere is served.
 *
 * @param plain - Its plain address.
 * @param bytes - What it holds.
 * @returns The address with the fingerprint of that. It is the plain one
 *   for a file that cannot be read: whoever asks for it is told so.
 */
async function fetchedAddress(
  plain: string,
  bytes: Promise<Bytes>,
): Promise<string> {
  const content = await bytes.catch(() => null);
  return content === null ? plain : fingerprintedName(plain, content);
}

/**
 * Lists the app's files that a page names.
 *
 * @param html - The page.
 * @param listed - What may be served.
 * @returns Each name, as the page has it: with a fingerprint, or plain.
 */
function filesNamedIn(
  html: string,
  listed: ReadonlyMap<string, PageFile>,
): ReadonlyArray<string> {
  const files = [...listed.values()].map(({ file }) => file);
  return [...html.matchAll(NAMED)]
    .map(([, name = ""]) => name)
    .filter((name) =>
      files.some((plain) => name === plain || isFingerprinted(name, plain)),
    );
}

/**
 * Gives what a file held when it was read.
 *
 * @param reading - The reading.
 * @param file - The file's name in the folder.
 * @returns Its bytes.
 * @throws When it could not be read, or is none of the app's.
 */
async function heldIn({ held }: Reading, file: string): Promise<Bytes> {
  const bytes = held.get(file);
  if (bytes === undefined) {
    throw new Error(`the app has no page file named ${file}`);
  }
  return bytes;
}

/**
 * Tells whether a reading found the page whole: every page, and every file
 * that one of them names.
 *
 * @param reading - The reading.
 * @param listed - What may be served, by its plain address.
 * @returns `true` when it did.
 * @throws When one of them is there, and cannot be read or finished.
 */
async function isWhole(
  reading: Reading,
  listed: ReadonlyMap<string, PageFile>,
): Promise<boolean> {
  for (const { file, page } of listed.values()) {
    if (page !== true) {
      continue;
    }
    if (!reading.held.has(file)) {
      return false;
    }
    const html = new TextDecoder().decode(await heldIn(reading, file));
    for (const name of filesNamedIn(html, listed)) {
      const named = reading.served.get(`/${name}`);
      if (named === undefined) {
        return false;
      }
      await heldIn(reading, named.file);
    }
  }
  return true;
}

/**
 * Reads the files in the folder, each once.
 *
 * @param folder - The folder.
 * @param listed - What may be served, by its plain address.
 * @param finish - What else a page needs before it is served.
 * @returns What was found.
 */
async function readFolder(
  folder: URL,
  listed: ReadonlyMap<string, PageFile>,
  finish: (page: string, html: string) => string,
): Promise<Reading> {
  const held = new Map<string, Promise<Bytes>>();
  const served = new Map<string, PageFile>();
  const addresses = new Map<string, string>();

  const readNow = async (name: string): Promise<Bytes> =>
    new Uint8Array(await readFile(new URL(name, folder)));
  const finished = async (page: string): Promise<Bytes> =>
    new TextEncoder().encode(
      finish(page, new TextDecoder().decode(await readNow(page))),
    );
  const hold = (name: string, bytes: Promise<Bytes>): Promise<Bytes> => {
    /*- Whoever asks for the file is told that it failed. */
    bytes.catch(() => undefined);
    held.set(name, bytes);
    return bytes;
  };

  const names = await namesIn(folder);
  for (const [plain, listing] of listed) {
    const { file, page, fetched, unnamed } = listing;
    if (page === true) {
      if (names.includes(file)) {
        hold(file, finished(file));
        served.set(plain, listing);
      }
      continue;
    }
    if (fetched === true) {
      if (names.includes(file)) {
        const at = await fetchedAddress(plain, hold(file, readNow(file)));
        addresses.set(plain, at);
        served.set(at, { ...listing, kept: at !== plain });
      }
      continue;
    }
    for (const name of names.filter((one) => isFingerprinted(one, file))) {
      if (await fits(name, file, hold(name, readNow(name)))) {
        addresses.set(plain, `/${name}`);
        served.set(`/${name}`, { ...listing, file: name, kept: true });
        if (unnamed === true) {
          served.set(plain, { ...listing, file: name });
        }
      }
    }
  }
  return { held, served, addresses };
}

/**
 * Picks the files that are fetched from elsewhere, or the app's own.
 *
 * @param listed - What may be served, by its plain address.
 * @param wanted - `true` for the fetched ones.
 * @returns Those.
 */
function fetchedOnes(
  listed: ReadonlyMap<string, PageFile>,
  wanted: boolean,
): ReadonlyMap<string, PageFile> {
  return new Map(
    [...listed].filter(([, { fetched = false }]) => fetched === wanted),
  );
}

/**
 * Reads an app's page files from the folder that its build wrote: each
 * once, now.
 *
 * @param folder - The folder.
 * @param listed - What may be served, by its plain address.
 * @param finish - What else a page needs before it is served: takes its
 *   name and its HTML, and gives the HTML.
 * @returns What gives them.
 */
export async function pageFiles(
  folder: URL,
  listed: ReadonlyMap<string, PageFile>,
  finish: (page: string, html: string) => string,
): Promise<PageFiles> {
  const own = fetchedOnes(listed, false);
  const fetched = await readFolder(folder, fetchedOnes(listed, true), finish);
  let current = await readFolder(folder, own, finish);
  const served = new Map([...fetched.served, ...current.served]);

  const takeOver = async (): Promise<boolean> => {
    const next = await readFolder(folder, own, finish);
    if (!(await isWhole(next, listed))) {
      return false;
    }
    for (const address of current.served.keys()) {
      served.delete(address);
    }
    for (const [address, file] of next.served) {
      served.set(address, file);
    }
    current = next;
    return true;
  };
  /*- One reading at a time. Of two that are asked for at once, the one
      that begins last then also ends last, and is the one that stands. */
  let turn: Promise<unknown> = Promise.resolve();
  const readAgain = async (): Promise<boolean> => {
    const reading = turn.then(takeOver);
    turn = reading.catch(() => undefined);
    return reading;
  };

  return {
    served,
    addressOf: (plain) =>
      (own.has(plain) ? current : fetched).addresses.get(plain) ?? plain,
    read: (file) => heldIn(fetched.held.has(file) ? fetched : current, file),
    isBuilt: async () => (await isWhole(current, listed)) || readAgain(),
    readAgain,
  };
}

/**
 * Refuses to start an app whose page is not built. The app's own npm
 * script starts it and builds nothing. So the message names the script
 * that builds the app's page.
 *
 * @param isBuilt - The app's check that its page is built.
 * @param buildScript - The npm script that builds its page, such as
 *   `build`.
 * @throws {@link UserError} When it is not.
 */
export async function requirePageBuilt(
  isBuilt: () => Promise<boolean>,
  buildScript: string,
): Promise<void> {
  if (!(await isBuilt())) {
    throw new UserError(
      `the app is not built; run npm run ${buildScript}, then start again`,
      500,
    );
  }
}
