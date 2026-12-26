/**
 * Settings → USD price updates: how often the app asks for the prices
 * in US dollars.
 *
 * The app offers a few choices (`config/defaults/prices.json`) and
 * keeps the one that is picked (`lib/prices/price-frequency.ts`). This
 * module makes a menu item of each, of which one is marked. The mark
 * moves once the app has saved the pick, so it always shows what
 * stands. What stands is read when the page starts, and again each
 * time the menu opens, since another tab may have changed it.
 *
 * @module
 */
import type { PriceFrequencyView } from "../../../lib/prices/price-frequency.ts";
import {
  API_PATHS,
  type PriceFrequencyBody,
} from "../../../lib/staking/api-paths.ts";
import { ApiError, getJson, postJson } from "../../../lib/ui/api.ts";
import { byId, setVisible } from "../../../lib/ui/dom.ts";
import { latest } from "../../../lib/ui/latest.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { cloneTemplate } from "../../../lib/ui/template.ts";
import type { Notices } from "./notices.ts";

/** The minutes an hour has. */
const HOUR = 60;

/** The notice that says a pick was not saved. */
const NOTICE = "price-updates";

/** What is said when a pick failed with no words of its own. */
const NOT_SAVED = "The choice could not be saved, and nothing was changed.";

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
 * @param notices - The page's notices.
 */
export function setUpPriceUpdates(
  notices: Pick<Notices, "show" | "clear" | "announce">,
): void {
  const group = byId("gofurs-price-updates", HTMLDivElement);
  /*- The menu item of each choice, by its minutes. */
  const items = new Map<number, HTMLButtonElement>();
  /*- Whether a pick is being saved. */
  let saving = false;

  const draw = (view: PriceFrequencyView): void => {
    for (const minutes of view.choices) {
      if (!items.has(minutes)) {
        const item = cloneTemplate("gofurs-choice-template", HTMLButtonElement);
        item.textContent = choiceLabel(minutes);
        item.addEventListener("click", () => {
          pick(minutes);
        });
        items.set(minutes, item);
        group.append(item);
      }
    }
    for (const [minutes, item] of items) {
      item.setAttribute("aria-checked", String(minutes === view.minutes));
    }
    setVisible(group, true);
  };

  const reader = latest<number | null, PriceFrequencyView>({
    tag: "prices",
    what: "how often the prices are updated",
    load: (picked, signal) =>
      picked === null
        ? getJson<PriceFrequencyView>(API_PATHS.priceFrequency, signal)
        : postJson<PriceFrequencyView>(
            API_PATHS.priceFrequency,
            { minutes: picked } satisfies PriceFrequencyBody,
            signal,
          ),
    draw: (view, picked) => {
      draw(view);
      const often = `updated ${everyText(view.minutes)}`;
      if (picked === null) {
        pageLog.verbose(`[prices] the USD prices are ${often}`);
      } else {
        pageLog.info(`[prices] the USD prices are now ${often}`);
        saving = false;
        notices.clear(NOTICE);
        notices.announce(
          `The USD prices are now updated ${everyText(view.minutes)}.`,
        );
      }
    },
    fail: (error, picked) => {
      /*- Without an answer the mark stays where it is, and where there
          is none yet, the choices stay out of the menu. */
      if (picked !== null) {
        saving = false;
        notices.show(
          "error",
          error instanceof ApiError ? error.message : NOT_SAVED,
          NOTICE,
        );
      }
    },
  });

  const pick = (minutes: number): void => {
    if (!saving) {
      saving = true;
      void reader.ask(minutes);
    }
  };

  const read = (): void => {
    if (!saving) {
      void reader.ask(null);
    }
  };

  byId("gofurs-settings-menu", HTMLDivElement).addEventListener(
    "toggle",
    (event) => {
      if (event.newState === "open") {
        read();
      }
    },
  );
  read();
}
