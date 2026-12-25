/**
 * The server's address as a URL writes it: its host and its port.
 *
 * An IPv6 address holds colons, so a URL writes it between square
 * brackets: `[::1]:4747`. A browser sends the same text in its `Host`
 * header, and in the `Origin` of a request it makes. So the server
 * writes its own address this one way, wherever it compares it with
 * what a browser sent, or shows it to a person.
 *
 * @module
 */
import type { ServerSettings } from "../config/settings.ts";

/**
 * Writes a server's host and port as a URL does.
 *
 * @param listen - The address and port the server listens on.
 * @returns Such as `127.0.0.1:4747`, or `[::1]:4747`.
 */
export function authorityOf(listen: ServerSettings): string {
  const host = listen.host.includes(":") ? `[${listen.host}]` : listen.host;
  return `${host}:${listen.port}`;
}
