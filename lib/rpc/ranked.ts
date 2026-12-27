/**
 * The order a person set for a list of the app's: its rpc endpoints, or
 * the providers of the chain's past.
 *
 * @module
 */

/**
 * Puts a list into a person's order: the ones they named, in that
 * order, and then the rest as they stood. So one that a new version of
 * the app brings is there at once, last. A name that stands for none of
 * them is passed over, and so is one that comes a second time.
 *
 * @param list - The list. No two have the same name.
 * @param names - The names, in the person's order; none for the list as
 *   it stands.
 * @returns The list in that order.
 */
export function ranked<T extends { readonly name: string }>(
  list: ReadonlyArray<T>,
  names: ReadonlyArray<string>,
): ReadonlyArray<T> {
  const named = new Set(names);
  return [
    ...[...named].flatMap((name) => list.filter((item) => item.name === name)),
    ...list.filter(({ name }) => !named.has(name)),
  ];
}
