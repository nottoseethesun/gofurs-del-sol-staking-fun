/**
 * The logos of the two tokens, the coin and the staking token: the app's,
 * or the copies of them that this browser stores.
 *
 * The app's build saves a logo, and its server hands it to the page.
 * The page keeps a copy in the browser's local storage. So it has the
 * logo also when the server has none to give, as after a build that
 * could not fetch it, and when the request for it fails.
 *
 * - **The copy first, then the server's.** The copy is shown with no
 *   request. Where the server's logo is another picture, it takes the
 *   copy's place, on the page and in the storage.
 * - **Only a picture that the browser can show.** Each is decoded before
 *   it is shown, so a damaged one is as good as none.
 * - **Nothing in its place.** The style sheet draws each logo in front of
 *   the amounts of its token, and the coin's in the top row too. While the
 *   page has no logo of the coin, an amount has the token's text in front
 *   (`marks.ts`), and the top row has nothing there. The top row keeps the
 *   logo's room free until the page knows that it has none to show.
 *
 * @module
 */
import { base64Of } from "../../../lib/base64.ts";
import { reasonOf } from "../../../lib/error-message.ts";
import { getBytes, logFailed } from "../../../lib/ui/api.ts";
import {
  browserStore,
  type BrowserStore,
  type StorageLike,
} from "../../../lib/ui/browser-store.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import type { AppInfo } from "../server/routes.ts";

/** One of the two logos: where the browser and the style sheet have it. */
interface PageLogo {
  /** What the log calls it. */
  readonly name: string;
  /** The key it stands under in the browser's storage. */
  readonly key: string;
  /** The style sheet's name for the picture. */
  readonly picture: string;
  /** The class of a page that has the picture. */
  readonly shown: string;
}

/** The coin's logo. */
export const COIN_LOGO: PageLogo = {
  name: "the coin's logo",
  key: "gofurs-del-sol-staking:logo",
  picture: "--gofurs-coin-logo",
  shown: "gofurs-with-coin-logo",
};

/** The staking token's logo. */
export const STAKING_LOGO: PageLogo = {
  name: "the staking token's logo",
  key: "gofurs-del-sol-staking:staking-logo",
  picture: "--gofurs-staking-logo",
  shown: "gofurs-with-staking-logo",
};

/** What an image's address begins with when it holds a whole PNG. */
const PNG_ADDRESS = "data:image/png;base64,";

/** The text of a stored PNG. */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The class of a page that will not have the coin's logo. */
const WITHOUT_COIN = "gofurs-without-coin-logo";

/** What a logo is read with. */
export interface TokenLogoDeps {
  /** What the log calls the logo. */
  readonly name: string;
  /** Where the server has the logo; `null` where it has none. */
  readonly address: string | null;
  /** Asks the server for the logo's bytes. */
  readonly load: (address: string) => Promise<Uint8Array>;
  /** The copy that this browser stores. */
  readonly store: Pick<BrowserStore, "read" | "write">;
  /** Decodes a picture. It rejects when the browser cannot. */
  readonly decode: (address: string) => Promise<void>;
  /** Shows a picture that was decoded. */
  readonly show: (address: string) => void;
}

/**
 * Finds a token's logo, and shows it: at once where this browser stores a
 * copy of it, and then as the server has it.
 *
 * @param deps - Where it comes from, and what shows it.
 * @returns Whether a logo is shown, once it stands as it will stay. It
 *   never rejects.
 */
export async function readTokenLogo(deps: TokenLogoDeps): Promise<boolean> {
  const show = async (png: string, whose: string): Promise<boolean> => {
    const address = `${PNG_ADDRESS}${png}`;
    try {
      await deps.decode(address);
    } catch (error) {
      pageLog.warn(
        `[page] this browser cannot show ${deps.name}, ${whose}: ` +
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
    pageLog.info(`[stored] found in this browser: ${deps.name}`);
  }
  if (deps.address === null) {
    pageLog.info(`[page] the app has not saved ${deps.name}`);
    return hasCopy;
  }
  let png: string;
  try {
    png = base64Of(await deps.load(deps.address));
  } catch (error) {
    logFailed(`[page] the app did not give ${deps.name}`, error);
    return hasCopy;
  }
  if (hasCopy && png === copy) {
    return true;
  }
  if (!(await show(png, "as the app has it"))) {
    return hasCopy;
  }
  if (deps.store.write(png) === "kept") {
    pageLog.info(`[stored] stored: ${deps.name}, ${png.length} characters`);
  }
  return true;
}

/**
 * Has the browser decode a picture.
 *
 * @param address - The picture's address.
 * @throws When the browser cannot.
 */
async function decodePicture(address: string): Promise<void> {
  const image = new Image();
  image.src = address;
  await image.decode();
}

/**
 * Hands a logo to the style sheet, for each place that shows it.
 *
 * @param logo - Which logo it is.
 * @param address - The picture's address.
 */
function showLogo(logo: PageLogo, address: string): void {
  const root = document.documentElement;
  root.style.setProperty(logo.picture, `url("${address}")`);
  root.classList.add(logo.shown);
}

/**
 * Shows the two logos, each as soon as the page has it. Without a logo of
 * the coin, the top row gives up its room.
 *
 * @param info - Where the server has them.
 * @param storage - The browser's storage; `null` where it has none for
 *   the app.
 * @returns Once both stand as they will stay. It never rejects.
 */
export async function showLogos(
  info: Pick<AppInfo, "coinLogo" | "stakingLogo">,
  storage: StorageLike | null,
): Promise<void> {
  const read = async (
    logo: PageLogo,
    address: string | null,
  ): Promise<boolean> =>
    readTokenLogo({
      name: logo.name,
      address,
      load: getBytes,
      store: browserStore(storage, logo.key),
      decode: decodePicture,
      show: (picture) => {
        showLogo(logo, picture);
      },
    });
  const staking = read(STAKING_LOGO, info.stakingLogo);
  if (!(await read(COIN_LOGO, info.coinLogo))) {
    document.documentElement.classList.add(WITHOUT_COIN);
  }
  await staking;
}
