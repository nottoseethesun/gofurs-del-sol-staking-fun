/**
 * Settings → USD Price Updates: how often the app asks for the prices
 * in US dollars.
 *
 * The app's settings offer a few choices, and say which one holds unless
 * a person picks another (`config/defaults/prices.json`). This module
 * makes a menu item of each, of which one is marked. A pick is kept in
 * this browser (`local-settings.ts`), and the app goes by it from the
 * next read on. The mark is drawn again each time the menu opens, since
 * another tab may have changed the pick, or cleared it.
 *
 * @module
 */
import {
  priceMinutesOf,
  type PriceChoices,
} from "../../../lib/config/own-settings.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { cloneTemplate } from "../../../lib/ui/template.ts";
import { NOT_STORED, type LocalSettings } from "./local-settings.ts";
import type { Notices } from "./notices.ts";

/** What the choices use from the rest of the client. */
export interface PriceUpdatesDeps {
  /** What the app's settings offer. */
  readonly prices: PriceChoices;
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "current" | "set">;
  /** The client's notices. */
  readonly notices: Pick<Notices, "announce" | "clear" | "show">;
}

/** The minutes an hour has. */
const HOUR = 60;

/** The notice that says a pick was not stored. */
const NOTICE = "price-updates";

/**
 * Names a choice, as the menu shows it.
 *
 * @param minutes - The minutes from one update to the next.
 * @returns Such as `5 Minutes`, `Hourly` or `2 Hours`.
 */
export function choiceLabel(minutes: number): string {
  if (minutes % HOUR === 0) {
    const hours = minutes / HOUR;
    return hours === 1 ? "Hourly" : `${hours} Hours`;
  }
  return minutes === 1 ? "1 Minute" : `${minutes} Minutes`;
}

/**
 * Says how often, inside a sentence.
 *
 * @param minutes - The minutes from one update to the next.
 * @returns Such as `every 5 minutes`, `every hour` or `every 2 hours`.
 */
export function everyText(minutes: number): string {
  if (minutes % HOUR === 0) {
    const hours = minutes / HOUR;
    return hours === 1 ? "every hour" : `every ${hours} hours`;
  }
  return minutes === 1 ? "every minute" : `every ${minutes} minutes`;
}

/**
 * Sets up the choices in the Settings menu.
 *
 * @param deps - What the app offers, and what the person set.
 */
export function setUpPriceUpdates(deps: PriceUpdatesDeps): void {
  const { prices, settings, notices } = deps;
  const group = byId("gofurs-price-updates", HTMLDivElement);
  const items = prices.updateChoices.map((minutes) => {
    const item = cloneTemplate("gofurs-choice-template", HTMLButtonElement);
    item.textContent = choiceLabel(minutes);
    item.addEventListener("click", () => {
      pick(minutes);
    });
    return { minutes, item };
  });

  const mark = (): void => {
    const now = priceMinutesOf(settings.current(), prices);
    for (const { minutes, item } of items) {
      item.setAttribute("aria-checked", String(minutes === now));
    }
  };

  const pick = (minutes: number): void => {
    const outcome = settings.set({ usdPriceMinutes: minutes });
    mark();
    const said = `The USD prices are now updated ${everyText(minutes)}.`;
    if (outcome === "kept") {
      notices.clear(NOTICE);
      notices.announce(said);
    } else {
      notices.show("status", `${said} ${NOT_STORED}`, NOTICE);
    }
  };

  group.append(...items.map(({ item }) => item));
  mark();
  setVisible(group, true);
  byId("gofurs-settings-menu", HTMLDivElement).addEventListener(
    "toggle",
    (event) => {
      if (event.newState === "open") {
        mark();
      }
    },
  );
}
