/**
 * Small typed helpers over the page's markup.
 *
 * Every element the code uses is looked up by id. Each is checked
 * against the type the code expects. So a renamed id fails loudly at
 * startup, instead of as a silent `null` later. Visibility is a class,
 * never an inline style.
 *
 * @module
 */

/**
 * Finds an element by id, of a known type.
 *
 * @param id - The element's id.
 * @param type - The element's class, such as `HTMLButtonElement`.
 * @returns The element.
 * @throws When there is no such element, or it is another type.
 */
export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`#${id} is missing, or is not a ${type.name}`);
  }
  return element;
}

/**
 * Finds a descendant by selector, of a known type.
 *
 * @param root - Where to look.
 * @param selector - A CSS selector.
 * @param type - The element's class.
 * @returns The element.
 * @throws When there is no such element, or it is another type.
 */
export function within<T extends Element>(
  root: ParentNode,
  selector: string,
  type: new () => T,
): T {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`${selector} is missing, or is not a ${type.name}`);
  }
  return element;
}

/**
 * Shows or hides an element, through the `gofurs-hidden` class.
 *
 * @param element - The element.
 * @param visible - Whether to show it.
 */
export function setVisible(element: Element, visible: boolean): void {
  element.classList.toggle("gofurs-hidden", !visible);
}

/** One choice a select offers. */
export interface Choice {
  readonly value: string;
  readonly label: string;
}

/**
 * Fills a select with its choices. It keeps the one chosen while that
 * is still offered. Otherwise the first is chosen.
 *
 * @param select - The select.
 * @param choices - What it offers, in order.
 */
export function fillSelect(
  select: HTMLSelectElement,
  choices: ReadonlyArray<Choice>,
): void {
  const chosen = select.value;
  select.replaceChildren(
    ...choices.map((choice) => new Option(choice.label, choice.value)),
  );
  if (choices.some((choice) => choice.value === chosen)) {
    select.value = chosen;
  }
}
