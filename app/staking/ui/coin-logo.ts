/**
 * The coin's logo: the app's, or the copy of it that this browser
 * stores.
 *
 * The app's build saves the logo, and its server hands it to the page.
 * The page keeps a copy in the browser's local storage. So it has the
 * logo also when the server has none to give, as after a build that
 * could not fetch it, and when the request for it fails.
 *
 * - **The copy first, then the server's.** The copy is shown with no
 *   request. Where the server's logo is another picture, it takes the
 *   copy's place, on the page and in the storage.
 * - **Only a picture that the browser can show.** Each is decoded before
 *   it is shown, so a damaged one is as good as none.
 * - **Nothing in its place.** The style sheet draws the logo, in the top
 *   row and in front of each amount of the staked token. While the page
 *   has none, the top row has nothing there, and an amount has the
 *   token's text in front (`marks.ts`). The top row keeps the logo's room
 *   free until the page knows that it has none to show.
 *
 * @module
 */
import { base64Of } from "../../../lib/base64.ts";
import { reasonOf } from "../../../lib/error-message.ts";
import { logFailed } from "../../../lib/ui/api.ts";
import type { BrowserStore } from "../../../lib/ui/browser-store.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";

/** The key the logo stands under in the browser's storage. */
export const LOGO_KEY = "gofurs-del-sol-staking:logo";

/** What an image's address begins with when it holds a whole PNG. */
const PNG_ADDRESS = "data:image/png;base64,";

/** The text of a stored PNG. */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The style sheet's name for the picture. */
const PICTURE = "--gofurs-coin-logo";

/** The class of a page that has the picture, and of one that will not. */
const WITH_PICTURE = "gofurs-with-coin-logo";
const WITHOUT_PICTURE = "gofurs-without-coin-logo";

/** What the logo is read with. */
export interface CoinLogoDeps {
  /**
   * The token's mark, as the server gave it: the logo's address, or a
   * text where the server has no logo.
   */
  readonly mark: string;
  /** Asks the server for the logo's bytes. */
  readonly load: (address: string) => Promise<Uint8Array>;
  /** The copy that this browser stores. */
  readonly store: Pick<BrowserStore, "read" | "write">;
  /** Decodes a picture. It rejects when the browser cannot. */
  readonly decode: (address: string) => Promise<void>;
  /** Shows a picture that was decoded. */
  readonly show: (address: string) => void;
  /** Gives up the logo's room: there is no picture to show. */
  readonly hide: () => void;
}

/**
 * Tells a logo's address from the text that stands in for a logo.
 *
 * @param mark - What the server gave as the token's mark.
 * @returns `true` when it is the address of an image.
 */
export function isLogoAddress(mark: string): boolean {
  return mark.startsWith("/");
}

/**
 * Finds the coin's logo, and shows it: at once where this browser stores a
 * copy of it, and then as the server has it.
 *
 * @param deps - Where it comes from, and what shows it.
 * @returns Whether a logo is shown, once it stands as it will stay. It
 *   never rejects.
 */
async function findLogo(deps: CoinLogoDeps): Promise<boolean> {
  const show = async (png: string, whose: string): Promise<boolean> => {
    const address = `${PNG_ADDRESS}${png}`;
    try {
      await deps.decode(address);
    } catch (error) {
      pageLog.warn(
        `[page] this browser cannot show the coin's logo, ${whose}: ` +
          reasonOf(error),
      );
      return false;
    }
    deps.show(address);
    return true;
  };

  const stored = deps.store.read();
  const copy =
    typeof stored === "string" && BASE64.test(stored) ? stored : null;
  const hasCopy = copy !== null && (await show(copy, "as it stores it"));
  if (hasCopy) {
    pageLog.info("[stored] found in this browser: the coin's logo");
  }
  if (!isLogoAddress(deps.mark)) {
    pageLog.info("[page] the app has no logo of the coin saved");
    return hasCopy;
  }
  let png: string;
  try {
    png = base64Of(await deps.load(deps.mark));
  } catch (error) {
    logFailed("[page] the app did not give the coin's logo", error);
    return hasCopy;
  }
  if (hasCopy && png === copy) {
    return true;
  }
  if (!(await show(png, "as the app has it"))) {
    return hasCopy;
  }
  if (deps.store.write(png) === "kept") {
    pageLog.info(`[stored] stored: the coin's logo, ${png.length} characters`);
  }
  return true;
}

/**
 * Shows the coin's logo, or gives up its room where there is none to show.
 *
 * @param deps - Where it comes from, and what shows it.
 * @returns Once the logo stands as it will stay. It never rejects.
 */
export async function readCoinLogo(deps: CoinLogoDeps): Promise<void> {
  if (!(await findLogo(deps))) {
    deps.hide();
  }
}

/**
 * Has the browser decode a picture.
 *
 * @param address - The picture's address.
 * @throws When the browser cannot.
 */
export async function decodePicture(address: string): Promise<void> {
  const image = new Image();
  image.src = address;
  await image.decode();
}

/**
 * Hands the coin's logo to the style sheet, for each place that shows it.
 *
 * @param address - The picture's address.
 */
export function showCoinLogo(address: string): void {
  const root = document.documentElement;
  root.style.setProperty(PICTURE, `url("${address}")`);
  root.classList.add(WITH_PICTURE);
}

/**
 * Tells the style sheet that there is no logo to keep room for.
 */
export function hideCoinLogo(): void {
  document.documentElement.classList.add(WITHOUT_PICTURE);
}
