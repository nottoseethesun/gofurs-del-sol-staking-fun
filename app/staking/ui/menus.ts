/**
 * The header's menus: Help, Settings and the connected wallet's.
 *
 * Each menu is a button and a popover of the browser's own. The
 * markup ties the two (`commandfor`, `command="toggle-popover"`), so
 * a click, Enter or Space on the button opens and closes the menu with
 * no script at all, and Escape or a click elsewhere closes it. The
 * markup also asks the browser to move between a menu's items with the
 * arrow keys (`focusgroup`). This module adds only what those leave
 * out:
 *
 * - A menu opened from the keyboard is entered: its first item takes
 *   the focus. One opened with the pointer is not.
 * - Arrow Down on a menu's button opens the menu and enters it.
 * - Home and End move to a menu's first and last item.
 * - The pointer moves the focus with it, so one item is lit at a time.
 * - Choosing an item closes the menu and puts the focus back on its
 *   button, before the item does what it does. A choice of a few, of
 *   which one is marked, closes the menu a moment later: the person
 *   sees the mark move.
 * - Tab leaves the menu and closes it, and so does the focus landing
 *   anywhere else.
 * - The button's `aria-expanded` follows the menu.
 *
 * Where the browser lacks one of the newer pieces, the script stands
 * in for it: `popovertarget` for the button's command, the arrow keys
 * and the menu roles for `focusgroup`, and a place worked out from the
 * button's box where a menu cannot be anchored to it in CSS.
 *
 * A window can be too low for all of a menu. Its items then scroll, and
 * the keys bring the one with the focus into view.
 *
 * @module
 */

/** One menu: its button, its popover and the group of its items. */
interface Menu {
  readonly trigger: HTMLButtonElement;
  readonly popover: HTMLElement;
  readonly group: HTMLElement;
}

/** The gap between a menu and its button, or the window's edge, in pixels. */
const GAP = 6;

/** How long a menu stays once one of a few was chosen, in ms. */
const MARK_SEEN_MS = 300;

/** The keys that move within a menu. */
const MOVES = ["ArrowDown", "ArrowUp", "Home", "End"];

/** Whether the browser moves between a group's items by itself. */
function hasFocusGroup(): boolean {
  return "focusGroup" in HTMLElement.prototype;
}

/** Whether a button's `commandfor` works in this browser. */
function hasCommands(): boolean {
  return "commandForElement" in HTMLButtonElement.prototype;
}

/** Whether a menu can be anchored to its button in CSS. */
function hasAnchoring(): boolean {
  return CSS.supports("position-area: block-end");
}

/**
 * Whether a menu is open.
 *
 * @param menu - The menu.
 * @returns `true` while its popover shows.
 */
function isOpen(menu: Menu): boolean {
  return menu.popover.matches(":popover-open");
}

/**
 * A menu's items that can take the focus, in order.
 *
 * @param menu - The menu.
 * @returns Its buttons and links.
 */
function itemsOf(menu: Menu): ReadonlyArray<HTMLElement> {
  return [...menu.group.querySelectorAll("button, a")].filter(
    (item): item is HTMLElement =>
      item instanceof HTMLElement &&
      !(item instanceof HTMLButtonElement && item.disabled),
  );
}

/**
 * Finds the page's menus: every button that commands a popover which
 * holds a group of items.
 *
 * @returns The menus.
 */
function findMenus(): ReadonlyArray<Menu> {
  const menus: Array<Menu> = [];
  for (const trigger of document.querySelectorAll("button[commandfor]")) {
    const id = trigger.getAttribute("commandfor") ?? "";
    const popover = document.getElementById(id);
    const group = popover?.querySelector("[focusgroup]") ?? null;
    if (
      trigger instanceof HTMLButtonElement &&
      popover !== null &&
      group instanceof HTMLElement
    ) {
      menus.push({ trigger, popover, group });
    }
  }
  return menus;
}

/**
 * Puts a menu under its button, within the window: for a browser that
 * cannot anchor the one to the other in CSS. The buttons are in the
 * header, which is at the top of the window. So the room is below them.
 *
 * @param menu - The menu, open.
 */
function place(menu: Menu): void {
  const button = menu.trigger.getBoundingClientRect();
  const box = menu.popover.getBoundingClientRect();
  const left = Math.max(
    GAP,
    Math.min(button.right - box.width, window.innerWidth - box.width - GAP),
  );
  const top = button.bottom + GAP;
  menu.popover.style.left = `${left}px`;
  menu.popover.style.top = `${top}px`;
  menu.popover.style.right = "auto";
  menu.popover.style.maxHeight = `${window.innerHeight - top - GAP}px`;
}

/**
 * Moves within a menu for an arrow key, Home or End.
 *
 * @param menu - The menu.
 * @param event - The key.
 */
function move(menu: Menu, event: KeyboardEvent): void {
  const items = itemsOf(menu);
  const current = items.findIndex((item) => item === document.activeElement);
  if (current < 0 || items.length === 0) {
    return;
  }
  const last = items.length - 1;
  const step = event.key === "ArrowUp" ? -1 : 1;
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? last
        : (current + step + items.length) % items.length;
  event.preventDefault();
  event.stopPropagation();
  items[next]?.focus({ preventScroll: true });
  items[next]?.scrollIntoView({ block: "nearest" });
}

/**
 * Closes a menu, and puts the focus back on its button.
 *
 * @param menu - The menu.
 */
function close(menu: Menu): void {
  if (isOpen(menu)) {
    menu.trigger.focus();
    menu.popover.hidePopover();
  }
}

/**
 * Names a menu for a screen reader, and stands in for `focusgroup`
 * where the browser lacks it.
 *
 * @param menu - The menu.
 */
function describe(menu: Menu): void {
  menu.group.setAttribute("aria-labelledby", menu.trigger.id);
  if (hasFocusGroup()) {
    return;
  }
  menu.group.setAttribute("role", "menu");
  for (const item of itemsOf(menu)) {
    if (!item.hasAttribute("role")) {
      item.setAttribute("role", "menuitem");
    }
  }
}

/**
 * Makes one menu work.
 *
 * @param menu - The menu.
 * @param enterOnOpen - The menus to enter once they open: those
 *   opened from the keyboard.
 */
function wire(menu: Menu, enterOnOpen: WeakSet<HTMLElement>): void {
  /*- The timer that closes the menu after a choice of a few. */
  let closing: number | null = null;
  const stay = (): void => {
    if (closing !== null) {
      window.clearTimeout(closing);
      closing = null;
    }
  };
  describe(menu);
  if (!hasCommands()) {
    menu.trigger.setAttribute("popovertarget", menu.popover.id);
  }
  /*- The click comes before the browser opens the menu. A click that
      no pointer made counts no presses (`detail` is 0): it is the
      keyboard's, and its menu is entered. */
  menu.trigger.addEventListener("click", (event) => {
    if (event.detail === 0 && !isOpen(menu)) {
      enterOnOpen.add(menu.popover);
    }
  });
  menu.trigger.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown") {
      return;
    }
    event.preventDefault();
    if (isOpen(menu)) {
      itemsOf(menu)[0]?.focus();
    } else {
      enterOnOpen.add(menu.popover);
      menu.trigger.click();
    }
  });
  menu.popover.addEventListener("toggle", () => {
    stay();
    const open = isOpen(menu);
    menu.trigger.setAttribute("aria-expanded", String(open));
    if (!open) {
      enterOnOpen.delete(menu.popover);
      return;
    }
    if (!hasAnchoring()) {
      place(menu);
    }
    if (enterOnOpen.has(menu.popover)) {
      enterOnOpen.delete(menu.popover);
      itemsOf(menu)[0]?.focus();
    }
  });
  menu.group.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      /*- The focus goes to the button first, so Tab moves on from
          there, and never from inside a closed menu. */
      close(menu);
      return;
    }
    const arrows = event.key === "ArrowDown" || event.key === "ArrowUp";
    if (MOVES.includes(event.key) && !(arrows && hasFocusGroup())) {
      move(menu, event);
    }
  });
  menu.group.addEventListener("pointermove", (event) => {
    const item =
      event.target instanceof Element
        ? event.target.closest("button, a")
        : null;
    if (item instanceof HTMLElement && item !== document.activeElement) {
      item.focus({ preventScroll: true });
    }
  });
  /*- An item's own listener runs after this one, which is set for the
      way down. So a dialog the item opens finds the focus on the
      menu's button, and gives it back there when it closes. */
  menu.group.addEventListener(
    "click",
    (event) => {
      const item =
        event.target instanceof Element
          ? event.target.closest("button, a")
          : null;
      if (item?.getAttribute("role") === "menuitemradio") {
        stay();
        closing = window.setTimeout(() => {
          close(menu);
        }, MARK_SEEN_MS);
      } else if (item !== null) {
        close(menu);
      }
    },
    true,
  );
}

/**
 * Makes the header's menus work. Call once, when the page starts.
 */
export function setUpMenus(): void {
  const menus = findMenus();
  const enterOnOpen = new WeakSet<HTMLElement>();
  for (const menu of menus) {
    wire(menu, enterOnOpen);
  }
  /*- The focus landing outside a menu and its button closes the menu. */
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    for (const menu of menus) {
      const inside =
        menu.popover.contains(target) || menu.trigger.contains(target);
      if (isOpen(menu) && !inside) {
        menu.popover.hidePopover();
      }
    }
  });
}
