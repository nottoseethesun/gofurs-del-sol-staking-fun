/**
 * Test helper: a server of a test's own on a free port of this
 * machine, and a request sent to one byte for byte.
 *
 * The server listens on 127.0.0.1, on a port the system picks (port
 * 0), and is started as the app starts its own: the port is taken
 * first (`reserve`), then the server is given its handler. The one of
 * {@link withServer} is closed when the test's work ends, whether it
 * passed or failed. A test of closing a server starts it with
 * {@link serving}, and closes it itself.
 *
 * `fetch` writes `Host` itself, tidies a path, and will not send some
 * methods. A test of what the server does with a foreign `Host`, a
 * path that climbs, or a TRACE therefore writes its request to a
 * socket, exactly as it should arrive.
 *
 * @module
 */
import type { Server } from "node:http";
import { connect } from "node:net";
import type { ServerSettings } from "../../lib/config/settings.ts";
import {
  closeServer,
  reserve,
  type Handler,
} from "../../lib/http/node-adapter.ts";
import { logInto, noLog } from "./base-log.ts";
import type { Log } from "../../lib/log/log.ts";

/** A server of a test's own, listening. */
export interface Listening {
  /** Where it listens: 127.0.0.1, and the port the system picked. */
  readonly listen: ServerSettings;
  /** Its origin, as a browser writes it. */
  readonly origin: string;
  /** Each line it has logged, oldest first. */
  readonly lines: ReadonlyArray<string>;
  /** The server itself. */
  readonly server: Server;
}

/**
 * Reads the port a listening server took.
 *
 * @param server - The server, listening on a port.
 * @returns The port.
 * @throws When the server listens on no port.
 */
export function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }
  return address.port;
}

/**
 * Serves a handler on a free port of this machine, for a test that
 * closes the server itself.
 *
 * @param handler - The handler.
 * @returns The server, listening. What it logs goes nowhere.
 */
export async function serving(handler: Handler): Promise<Server> {
  const taken = await reserve({ host: "127.0.0.1", port: 0 }, noLog());
  taken.serve(handler);
  return taken.server;
}

/**
 * Serves a handler on a free port of this machine for as long as a
 * test's work runs, then closes the server.
 *
 * @param handlerFor - Builds the handler, from where the server
 *   listens and where it logs.
 * @param use - The test's work. Every request it sends must be
 *   answered before it returns.
 * @returns What the work returned.
 */
export async function withServer<T>(
  handlerFor: (listen: ServerSettings, log: Log) => Handler,
  use: (at: Listening) => Promise<T>,
): Promise<T> {
  const lines: Array<string> = [];
  const log = logInto(lines);
  const taken = await reserve({ host: "127.0.0.1", port: 0 }, log);
  try {
    const listen = { host: "127.0.0.1", port: portOf(taken.server) };
    taken.serve(handlerFor(listen, log));
    return await use({
      listen,
      origin: `http://127.0.0.1:${listen.port}`,
      lines,
      server: taken.server,
    });
  } finally {
    await closeServer(taken.server);
  }
}

/**
 * Sends a request byte for byte, and reads the whole answer.
 *
 * @param port - The server's port, on 127.0.0.1.
 * @param raw - The request, exactly as sent. It must ask the server to
 *   close the connection once it has answered (`Connection: close`).
 * @returns The answer as text: its status line, its headers, a blank
 *   line and its body.
 */
export async function rawAnswer(port: number, raw: string): Promise<string> {
  const socket = connect(port, "127.0.0.1");
  socket.write(raw);
  let answer = "";
  for await (const chunk of socket) {
    answer += String(chunk);
  }
  return answer;
}

/**
 * Writes a read with no body, byte for byte, for {@link rawAnswer}.
 *
 * @param method - The method, such as `GET`.
 * @param target - The request's target, sent untouched: a path, with
 *   whatever dots and slashes the test writes.
 * @param host - What the request names in `Host`.
 * @returns The request.
 */
export function rawRequest(
  method: string,
  target: string,
  host: string,
): string {
  return `${method} ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`;
}

/**
 * Writes any request byte for byte, for {@link rawAnswer}: one with
 * headers of the test's own, and with a body when the test gives one.
 *
 * @param method - The method, such as `POST`.
 * @param target - The request's target, sent untouched.
 * @param headers - Each header to send, as its name and its value, in
 *   order. `Host` is among them only when the test writes it.
 * @param body - The body, exactly as sent; none when omitted. Its
 *   length is declared for it.
 * @returns The request.
 */
export function rawMessage(
  method: string,
  target: string,
  headers: ReadonlyArray<readonly [string, string]>,
  body = "",
): string {
  const lines = [
    `${method} ${target} HTTP/1.1`,
    ...headers.map(([name, value]) => `${name}: ${value}`),
    ...(body === ""
      ? []
      : [`Content-Length: ${new TextEncoder().encode(body).length}`]),
    "Connection: close",
    "",
    body,
  ];
  return lines.join("\r\n");
}

/**
 * Reads the headers of an answer from {@link rawAnswer}.
 *
 * @param answer - The answer, as text.
 * @returns Its headers, each read by its name in any case.
 */
export function rawHeaders(answer: string): Headers {
  const end = answer.indexOf("\r\n\r\n");
  const head = end === -1 ? answer : answer.slice(0, end);
  const headers = new Headers();
  for (const line of head.split("\r\n").slice(1)) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
    }
  }
  return headers;
}

/**
 * Reads the status an answer from {@link rawAnswer} begins with.
 *
 * @param answer - The answer, as text.
 * @returns The status, such as 200; `NaN` when the answer has none.
 */
export function rawStatus(answer: string): number {
  return Number(/^HTTP\/1\.1 (\d{3}) /.exec(answer)?.[1]);
}

/**
 * Reads the body of an answer from {@link rawAnswer}.
 *
 * @param answer - The answer, as text.
 * @returns What follows the headers' blank line; `""` when nothing does.
 */
export function rawBody(answer: string): string {
  const at = answer.indexOf("\r\n\r\n");
  return at === -1 ? "" : answer.slice(at + 4);
}
