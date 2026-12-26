/**
 * Serves a handler with Node's HTTP server. The handler is written as a
 * web-standard function, from `Request` to `Response`. This module
 * closes the server gracefully when the calling app shuts down: the
 * server stops listening, each request in flight is answered, and that
 * answer is the last on its connection. The app's page serves plain
 * HTTP on a loopback address only. The app's settings enforce that.
 *
 * Handlers stay free of Node's types. So tests call them directly, with
 * no server and no port. This module only translates between Node's
 * types and the web-standard `Request` and `Response`. A request's URL
 * is built from the address the server listens on. It is never built
 * from the request's own `Host`. The handler checks `Host` separately
 * (`guard.ts`). The handler is also told the client's address.
 *
 * Node accepts some requests a `Request` cannot represent, such as a
 * TRACE: the constructor throws. Such a request is answered 400 and
 * logged, and never reaches the handler. Left uncaught, the
 * constructor's error would take the server down at once. That would
 * skip the server's graceful shutdown.
 *
 * @module
 */
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse,
} from "node:http";
import { Readable } from "node:stream";
import type { ServerSettings } from "../config/settings.ts";
import { hasCode, messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { UserError } from "../user-error.ts";
import { authorityOf } from "./authority.ts";
import { UNEXPECTED, json } from "./respond.ts";

/** Who sent a request, as the connection says. */
export interface ClientInfo {
  /** The client's IP address, as the socket has it; `""` when unknown. */
  readonly address: string;
}

/**
 * A handler: from each request, and who sent it, to its response. The
 * server always says who sent it. A test that calls a handler directly
 * may leave that out.
 */
export type Handler = (
  request: Request,
  client?: ClientInfo,
) => Promise<Response>;

/**
 * Adapts Node's request to a `Request`.
 *
 * @param req - Node's request.
 * @param base - The server's own origin.
 * @param signal - Aborts when the browser goes away before the answer,
 *   so that a handler waiting for news stops waiting.
 * @returns The `Request`.
 */
export function toRequest(
  req: IncomingMessage,
  base: string,
  signal?: AbortSignal,
): Request {
  const headers = new Headers();
  for (let index = 0; index + 1 < req.rawHeaders.length; index += 2) {
    const name = req.rawHeaders[index];
    const value = req.rawHeaders[index + 1];
    if (name !== undefined && value !== undefined) {
      headers.append(name, value);
    }
  }
  const method = req.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  const init: RequestInit & { duplex: "half" } = {
    method,
    headers,
    body: hasBody
      ? (Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>)
      : null,
    duplex: "half",
    ...(signal === undefined ? {} : { signal }),
  };
  /*- Node leaves the target empty on a request whose first line it
      has not read. Such a request reads as one for the root. */
  const target = req.url === undefined || req.url === "" ? "/" : req.url;
  /*- A request names a path on this server. Text that begins with two
      slashes would be read as another server's address, and anything
      else that is no path as a whole address of its own. */
  if (!target.startsWith("/") || target.startsWith("//")) {
    throw new TypeError("the request names no path on this server");
  }
  return new Request(new URL(target, base), init);
}

/**
 * Writes a `Response` to Node's response.
 *
 * @param response - The handler's response.
 * @param res - Node's response.
 */
export async function writeResponse(
  response: Response,
  res: ServerResponse,
): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    res.setHeader(name, value);
  });
  res.end(new Uint8Array(await response.arrayBuffer()));
}

/** A port taken, its server waiting for the app's handler. */
export interface Reserved {
  /** The listening server. */
  readonly server: Server;
  /** From now on, answers every request with the handler. */
  readonly serve: (handler: Handler) => void;
}

/** Another program has the port that a server was to listen on. */
export class AddressInUseError extends UserError {
  override readonly name: string = "AddressInUseError";
}

/** What the server says of a request it could not read. */
const NOT_READ = "That request could not be read.";

/**
 * Names a request in the log. What follows its path is left out, as
 * `page-handler.ts` says why.
 *
 * @param req - Node's request.
 * @returns Its method and its path.
 */
function nameOf(req: IncomingMessage): string {
  const [path = ""] = (req.url ?? "").split("?", 1);
  return `${req.method} ${path}`;
}

/** What a reserved port answers until its app is ready, when not told. */
const STARTING: Handler = async () =>
  json(503, { error: "This app is still starting: try again in a moment." });

/**
 * Takes an app's port before the app changes anything, and resolves
 * once the server listens. So of two copies of an app, only one gets
 * past this point. The other has changed nothing.
 *
 * @param listen - The address and port, from config.
 * @param log - Where a request that could not be answered is logged.
 * @param meanwhile - What answers until {@link Reserved.serve} gives the
 *   server its handler. When omitted, every request is answered 503,
 *   "starting", which no readiness check takes for ready.
 * @returns The server, and how to give it its handler.
 * @throws {AddressInUseError} When another program has the port, naming
 *   the address.
 * @throws {UserError} When it cannot listen for any other reason,
 *   naming the address too.
 */
export async function reserve(
  listen: ServerSettings,
  log: Log,
  meanwhile: Handler = STARTING,
): Promise<Reserved> {
  const base = `http://${authorityOf(listen)}`;
  let handler = meanwhile;
  const server: Server = createServer();
  /*- An answer written once the server has stopped listening is the
      last on its connection, and says so. Node then closes the
      connection with the answer. It would otherwise keep the
      connection for a next request, and the server's close would wait
      until the connection had been idle for long enough. */
  const write = async (response: Response, res: ServerResponse) => {
    if (!server.listening) {
      res.setHeader("connection", "close");
    }
    await writeResponse(response, res);
  };
  /*- An answer the server writes by itself is built like every other,
      so it carries the same headers. Should even that fail, the
      request is ended with the status alone. */
  const answerBy = (res: ServerResponse, status: number, error: string) => {
    write(json(status, { error }), res).catch(() => {
      res.statusCode = status;
      res.end();
    });
  };
  const listener: RequestListener = (req, res) => {
    let request: Request;
    const gone = new AbortController();
    res.once("close", () => {
      if (!res.writableEnded) {
        gone.abort();
      }
    });
    try {
      request = toRequest(req, base, gone.signal);
    } catch (error) {
      log.warn(`[http] refused ${nameOf(req)}: ${String(error)}`);
      answerBy(res, 400, NOT_READ);
      return;
    }
    handler(request, { address: req.socket.remoteAddress ?? "" })
      .then((response) => write(response, res))
      .catch((error: unknown) => {
        log.error(
          `[http] could not answer ${nameOf(req)}: ${messageOf(error)}`,
          error,
        );
        answerBy(res, 500, UNEXPECTED);
      });
  };
  server.on("request", listener);
  await new Promise<void>((resolve, reject) => {
    const refused = (error: Error) => {
      const said = `Cannot listen on ${base}: ${messageOf(error)}.`;
      reject(
        hasCode(error, "EADDRINUSE")
          ? new AddressInUseError(said, 500)
          : new UserError(said, 500),
      );
    };
    server.once("error", refused);
    server.listen(listen.port, listen.host, () => {
      server.off("error", refused);
      resolve();
    });
  });
  return {
    server,
    serve: (next) => {
      handler = next;
    },
  };
}

/**
 * Serves a handler, and resolves once the server is listening.
 *
 * @param handler - The handler.
 * @param listen - The address and port, from config.
 * @param log - Where a request that could not be answered is logged.
 * @returns The listening server.
 * @throws {UserError} When it cannot listen, as on an address in use,
 *   naming the address.
 */
export async function serve(
  handler: Handler,
  listen: ServerSettings,
  log: Log,
): Promise<Server> {
  const reserved = await reserve(listen, log);
  reserved.serve(handler);
  return reserved.server;
}

/**
 * Starts closing a server gracefully, and hands back the wait for its
 * end. The two are apart so that a shutdown can stop the server
 * listening first, then end what holds its requests open, and only
 * then wait for them.
 *
 * The server stops listening at once, and closes each connection that
 * has no request in flight. A request already being answered is
 * answered first. Its connection closes with that answer, for a server
 * that {@link reserve} or {@link serve} made.
 *
 * @param server - The server, listening.
 * @returns The wait: it resolves once every connection is closed, and
 *   throws when the server was not listening.
 */
export function startClosing(server: Server): () => Promise<void> {
  const closed = new Promise<Error | undefined>((resolve) => {
    server.close(resolve);
    server.closeIdleConnections();
  });
  return async () => {
    const error = await closed;
    if (error !== undefined) {
      throw error;
    }
  };
}

/**
 * Closes a server gracefully, as {@link startClosing} does, and waits
 * for its end.
 *
 * @param server - The server, listening.
 * @returns Once every connection is closed.
 * @throws When the server was not listening.
 */
export async function closeServer(server: Server): Promise<void> {
  await startClosing(server)();
}
