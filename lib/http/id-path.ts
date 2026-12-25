/**
 * A route's path as the pattern a request's path is matched against,
 * and the id such a path names.
 *
 * A route table writes each path in code, such as `/api/tx/{id}`, where
 * `{id}` stands for an id: 1 to 64 letters, digits and hyphens. The
 * pattern matches the whole path, and the id is its one group. No
 * request shapes a pattern: only what a pattern is tried on comes from
 * a request.
 *
 * @module
 */
import { HttpError } from "./respond.ts";

/** What stands for an id in a path. */
const PLACE = "{id}";

/** An id in a path: 1 to 64 letters, digits and hyphens. */
const ID = "([A-Za-z0-9-]{1,64})";

/**
 * A path, as the pattern a route matches.
 *
 * @param path - The path, written in code; `{id}` stands for an id.
 * @returns The pattern, which matches the whole path.
 */
export function idPath(path: string): RegExp {
  return new RegExp(`^${path.replace(PLACE, ID)}$`);
}

/**
 * The id a path named.
 *
 * @param match - A match of a pattern {@link idPath} made.
 * @param missing - What to tell the caller when the path names none.
 * @returns The id.
 * @throws {HttpError} With status 400, when the pattern has no id.
 */
export function idOf(match: RegExpExecArray, missing: string): string {
  const id = match[1];
  if (id === undefined) {
    throw new HttpError(missing, 400);
  }
  return id;
}
