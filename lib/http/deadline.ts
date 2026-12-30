/**
 * A limit on how long a request waits for its answer.
 *
 * A read of the network can take long when the network's endpoints are
 * slow or out of reach: the rpc decider waits, and tries again, for as
 * long as it takes (`lib/rpc/rpc-decider.ts`). A person at the page
 * should not wait that long with no word. So each request has a
 * deadline. Past it, the request is answered with a sentence that says
 * the network is slow, and the page tries again by itself.
 *
 * The work is told that its request gave up, through a signal. Work
 * that reads only may ignore the signal and run on: what it reads is
 * kept, and answers the next request. Work that would change something
 * checks the signal first, and stops. Work that holds something for its
 * request alone lets go of it then, and also when the browser is gone
 * ({@link untilOver}).
 *
 * @module
 */
import { HttpError } from "./respond.ts";

/** The status of an answer that says the network was too slow. */
const UNAVAILABLE = 503;

/**
 * Runs work that answers a request, within a deadline.
 *
 * @param ms - The deadline, in milliseconds.
 * @param message - What to tell the person when the deadline passes.
 * @param work - The work; its signal aborts when the deadline passes.
 * @returns The work's answer.
 * @throws {HttpError} When the deadline passes first, with status 503.
 */
export async function withDeadline<T>(
  ms: number,
  message: string,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      /*- The caller is answered first, and the work is told after.
          Work that fails the moment it is told would otherwise answer
          the caller with its own error. */
      reject(new HttpError(message, UNAVAILABLE));
      controller.abort();
    }, ms);
  });
  /*- The work starts inside the `try`. So work that throws before it
      returns a promise still has the deadline's timer cleared. */
  try {
    const answer = work(controller.signal);
    /*- Work that fails after its request gave up has no one to tell. */
    answer.catch(() => undefined);
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs work that answers a request, within a deadline, and tells it when
 * the request is over: the deadline has passed, or the browser that made
 * the request is gone.
 *
 * @param request - The request.
 * @param ms - The deadline, in milliseconds.
 * @param message - What to tell the person when the deadline passes.
 * @param work - The work; its signal aborts when the request is over.
 * @returns The work's answer.
 * @throws {HttpError} When the deadline passes first, with status 503.
 */
export async function untilOver<T>(
  request: Request,
  ms: number,
  message: string,
  work: (over: AbortSignal) => Promise<T>,
): Promise<T> {
  return withDeadline(ms, message, async (late) =>
    work(AbortSignal.any([late, request.signal])),
  );
}
