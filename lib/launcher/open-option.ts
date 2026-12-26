/**
 * The option that opens the app's page in the browser once the app
 * answers. The app's server declares it (`app/staking/server/cli.ts`).
 *
 * The desktop icon gives it (`lib/desktop-icon/starts.ts`). So it also
 * tells the installed command that the window it runs in is the app's
 * own (`launch.ts`). It stands by itself, so that the maker of the icon
 * loads nothing of the launcher.
 *
 * @module
 */

/** The option, as it is written on a command line. */
export const OPEN_OPTION = "--open";
