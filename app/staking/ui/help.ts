/**
 * The explanations behind each circled "i".
 *
 * Every explanation is written once, in the User Manual
 * (`user-manual.html`), as a section marked `data-help` with the
 * topic's key. The build copies those sections into the app's page,
 * inside a `<template>` (`scripts/build-page/assemble.ts`). A circled
 * "i" is a button that carries the same key in its own `data-help`.
 * Pressing it opens the one help dialog with a copy of its topic: the
 * topic's heading as the dialog's title, the rest as its text, and a
 * link to the same topic in the manual.
 *
 * A link inside a topic that points to another part of the manual
 * opens the manual there, in a new browser tab, since the app's own
 * page has no such part.
 *
 * A topic can show the accuracy notice, "A best effort, not an
 * audit". The notice is written once too, in the manual, and the build
 * copies it into the page in a `<template>` of its own. A topic marks
 * the place for it with `data-notice`, on the paragraph that refers to
 * the notice. The dialog shows a copy of the notice before that
 * paragraph: the notice itself, and then the link to the rest of it.
 *
 * @module
 */
import { byId } from "../../../lib/ui/dom.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { openDialog } from "./dialogs.ts";

/** Where the User Manual is served. */
const MANUAL = "/user-manual.html";

/** A topic's mark for the place where the accuracy notice goes. */
const NOTICE_MARK = "[data-notice]";

/** What the dialog says of a key that no topic has. */
const NO_TOPIC =
  "This part of the app has no short explanation. The User Manual " +
  "describes every part of the app.";

/** The explanations. */
export interface Help {
  /** Opens the help dialog on a topic. */
  readonly open: (key: string) => void;
  /**
   * A copy of a topic's text, without its heading, for a place of its
   * own on the page; empty when no topic has the key.
   */
  readonly textOf: (key: string) => ReadonlyArray<Node>;
}

/**
 * Makes a copied topic's links work from the app's page: one to
 * another part of the manual opens the manual there.
 *
 * @param copy - The copied topic.
 */
function retarget(copy: Element): void {
  for (const link of copy.querySelectorAll("a")) {
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      link.setAttribute("href", `${MANUAL}${href}`);
    }
    if (link.target === "") {
      link.target = "_blank";
      link.rel = "noopener";
    }
  }
}

/**
 * Puts the accuracy notice into a copied topic: a copy of it before
 * each paragraph the topic marks for it.
 *
 * @param copy - The copied topic.
 * @param notice - The notice, as the page holds it.
 */
function showNotice(copy: Element, notice: DocumentFragment): void {
  for (const mark of copy.querySelectorAll(NOTICE_MARK)) {
    mark.before(notice.cloneNode(true));
  }
}

/**
 * Builds the explanations, and makes every circled "i" on the page
 * open its topic. Call once, when the page starts.
 *
 * @returns The explanations.
 */
export function createHelp(): Help {
  const topics = byId("gofurs-help-topics", HTMLTemplateElement).content;
  const notice = byId("gofurs-accuracy-notice", HTMLTemplateElement).content;
  const dialog = byId("gofurs-help", HTMLDialogElement);
  const title = byId("gofurs-help-title", HTMLHeadingElement);
  const body = byId("gofurs-help-body", HTMLDivElement);
  const more = byId("gofurs-help-more", HTMLAnchorElement);

  /** A copy of a topic's section; `null` when no topic has the key. */
  const copyOf = (key: string): Element | null => {
    const topic = [...topics.querySelectorAll("section[data-help]")].find(
      (section) => section.getAttribute("data-help") === key,
    );
    const copy = topic?.cloneNode(true);
    if (!(copy instanceof Element)) {
      return null;
    }
    showNotice(copy, notice);
    retarget(copy);
    return copy;
  };

  const open = (key: string): void => {
    const copy = copyOf(key);
    const heading = copy?.querySelector("h3") ?? null;
    title.textContent = heading?.textContent?.trim() ?? "Help";
    heading?.remove();
    if (copy === null) {
      pageLog.error(`[page] no help topic has the key "${key}"`);
      body.replaceChildren(NO_TOPIC);
      more.href = MANUAL;
    } else {
      body.replaceChildren(...copy.childNodes);
      more.href = `${MANUAL}#help-${encodeURIComponent(key)}`;
    }
    body.scrollTop = 0;
    openDialog(dialog);
  };

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const button = target.closest("button[data-help]");
    const key = button?.getAttribute("data-help") ?? null;
    if (key !== null) {
      open(key);
    }
  });

  return {
    open,
    textOf: (key) => {
      const copy = copyOf(key);
      copy?.querySelector("h3")?.remove();
      return copy === null ? [] : [...copy.childNodes];
    },
  };
}
