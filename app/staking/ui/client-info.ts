/**
 * What the client knows from the start: its settings, and the app that
 * serves it.
 *
 * The settings are in the client's own HTML, in a block of JSON
 * (`lib/config/settings-block.ts`). They are what the files in `config/`
 * say. What a person set in this browser takes precedence over them
 * (`local-settings.ts`).
 *
 * @module
 */
import type { ClientSettings } from "../../../lib/config/client-settings.ts";
import { SETTINGS_BLOCK } from "../../../lib/config/settings-block.ts";
import { byId } from "../../../lib/ui/dom.ts";
import type { AppInfo } from "../server/routes.ts";

/** What the client knows from the start. */
export interface ClientInfo extends AppInfo, ClientSettings {}

/**
 * Reads the settings the client starts with.
 *
 * The client's HTML and its script ship together. So the block has the
 * shape the type names. The assertion records that, and does not check
 * it.
 *
 * @returns The settings.
 * @throws When the HTML has no such block.
 */
export function clientSettings(): ClientSettings {
  const block = byId(SETTINGS_BLOCK, HTMLScriptElement);
  const settings: unknown = JSON.parse(block.textContent);
  return settings as ClientSettings;
}
