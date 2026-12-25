/**
 * Rows and other repeating pieces of a page, made from its own markup.
 * Each is a `<template>` in the page's HTML, which html-validate checks
 * with the rest. The page code only clones it and fills in its text. So
 * the code holds no markup, and builds none.
 *
 * A template holds one element. The parts the code fills are marked
 * `data-part`, so the markup can change around them.
 *
 * @module
 */
import { byId, within } from "./dom.ts";

/**
 * Clones a template's one element.
 *
 * @param id - The template's id.
 * @param type - The class of the element it holds, such as
 *   `HTMLTableRowElement`.
 * @returns A fresh copy, not yet in the page.
 * @throws When there is no such template, or it holds another element.
 */
export function cloneTemplate<T extends Element>(
  id: string,
  type: new () => T,
): T {
  const template = byId(id, HTMLTemplateElement);
  const copy = template.content.firstElementChild?.cloneNode(true);
  if (!(copy instanceof type)) {
    throw new Error(`#${id} holds no ${type.name}`);
  }
  return copy;
}

/**
 * Finds a part of a cloned piece, by its `data-part`.
 *
 * @param root - The piece.
 * @param name - The part's name.
 * @param type - The part's class.
 * @returns The part.
 * @throws When the piece has no such part, or it is another type.
 */
export function part<T extends Element>(
  root: ParentNode,
  name: string,
  type: new () => T,
): T {
  return within(root, `[data-part="${name}"]`, type);
}
