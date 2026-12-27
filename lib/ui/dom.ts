/**
 * Small typed helpers over the page's markup.
 *
 * Every element the code uses is looked up by id. Each is checked
 * against the type the code expects. So a renamed id fails loudly at
 * startup, instead of as a silent `null` later. Visibility is a class,
 * never an inline style. A button that is off for a moment keeps the
 * focus, and a line that is read out by itself is written only when it
 * changes.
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

/** A button that can be off for a moment. */
export interface PressButton {
  /** Says that it is off, or on again. While it is off, a press does nothing. */
  readonly setOff: (isOff: boolean) => void;
}

/**
 * Has a button do something at each press.
 *
 * While the app works on a press, the button is off (`aria-disabled`).
 * It is not `disabled`: that would take the focus from the person who has
 * just pressed it.
 *
 * @param button - The button.
 * @param press - What a press does.
 * @returns The button, which is on.
 */
export function onPress(
  button: HTMLButtonElement,
  press: () => void,
): PressButton {
  let isOffNow = false;
  button.addEventListener("click", () => {
    if (!isOffNow) {
      press();
    }
  });
  return {
    setOff: (isOff) => {
      isOffNow = isOff;
      button.setAttribute("aria-disabled", String(isOff));
    },
  };
}

/**
 * Writes a line that a screen reader reads out each time it is written:
 * only when it changes.
 *
 * @param line - The line's element.
 * @returns Writes the line.
 */
export function liveLine(line: Element): (text: string) => void {
  let said: string | null = null;
  return (text) => {
    if (text !== said) {
      said = text;
      line.textContent = text;
    }
  };
}
