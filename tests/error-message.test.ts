/**
 * Tests for the message of anything thrown (`lib/error-message.ts`).
 * JavaScript lets any value be thrown, so a log line or a reply must
 * make text of each: an `Error`'s own message, the message of a plain
 * object that carries one, as a browser wallet throws, or the value as
 * text. An error whose message is empty is told by the errors it
 * gathers, or by its code. A reason has the message of each error behind
 * the first too, and the trace that the log keeps has the stack of each.
 * An error of the system's is known by its code.
 *
 * @module
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasCode, messageOf, reasonOf, traceOf } from "../lib/error-message.ts";
import { UserError } from "../lib/user-error.ts";

test("an Error gives its own message, without its name", () => {
  assert.equal(
    messageOf(new Error("the pool is closed")),
    "the pool is closed",
  );
  assert.equal(messageOf(new RangeError("too many days")), "too many days");
  assert.equal(messageOf(new UserError("no such stake")), "no such stake");
});

test("an Error with no message gives empty text", () => {
  assert.equal(messageOf(new Error()), "");
});

test("an error that gathers others, and says nothing itself, says what they say, each once", () => {
  const refusedAt = (address: string): Error =>
    new Error(`connect ECONNREFUSED ${address}`);
  const both = new AggregateError([refusedAt("::1:80"), refusedAt("[1]:80")]);
  assert.equal(
    messageOf(both),
    "connect ECONNREFUSED ::1:80; connect ECONNREFUSED [1]:80",
  );
  assert.equal(
    messageOf(
      new AggregateError([new Error("no route"), new Error("no route")]),
    ),
    "no route",
  );
  assert.equal(
    messageOf(new AggregateError([new Error("no route")], "all failed")),
    "all failed",
  );
  assert.equal(messageOf(new AggregateError([])), "");
});

test("an error that says nothing, and gathers none, is told by its code", () => {
  const coded = (code: unknown, errors: Array<unknown> = []): Error =>
    Object.assign(new AggregateError(errors), { code });
  assert.equal(messageOf(coded("ECONNREFUSED")), "ECONNREFUSED");
  assert.equal(messageOf(coded("ECONNREFUSED", [new Error()])), "ECONNREFUSED");
  assert.equal(messageOf(coded(4001)), "");
  assert.equal(messageOf({ message: "", code: "E_WALLET" }), "E_WALLET");
});

test("a thrown text is given as it is", () => {
  assert.equal(messageOf("the node hung up"), "the node hung up");
  assert.equal(messageOf(""), "");
});

test("any other thrown value is given as text", () => {
  assert.equal(messageOf(404), "404");
  assert.equal(messageOf(12n), "12");
  assert.equal(messageOf(false), "false");
  assert.equal(messageOf(null), "null");
  assert.equal(messageOf(undefined), "undefined");
  assert.equal(messageOf(Symbol("stop")), "Symbol(stop)");
  assert.equal(messageOf(["a", "b"]), "a,b");
});

test("an object with no message is given by its own toString", () => {
  assert.equal(messageOf({ toString: () => "rate limited" }), "rate limited");
  assert.equal(messageOf({ code: 4001 }), "[object Object]");
});

test("a plain object that carries a message gives it, as a wallet throws one", () => {
  assert.equal(
    messageOf({ code: 4001, message: "User rejected the request." }),
    "User rejected the request.",
  );
  assert.equal(messageOf({ message: "" }), "");
});

test("a message that is no text is not taken for one", () => {
  assert.equal(messageOf({ message: 42 }), "[object Object]");
  assert.equal(messageOf({ message: null }), "[object Object]");
});

test("an error of the system's is told by its code, and by nothing else", () => {
  const missing = Object.assign(new Error("no such file"), { code: "ENOENT" });
  assert.equal(hasCode(missing, "ENOENT"), true);
  assert.equal(hasCode(missing, "EEXIST"), false);
  assert.equal(hasCode(new Error("ENOENT: no such file"), "ENOENT"), false);
  for (const thrown of [{ code: "ENOENT" }, "ENOENT", null, undefined]) {
    assert.equal(hasCode(thrown, "ENOENT"), false, String(thrown));
  }
});

test("a reason is the message, then that of each error behind it", () => {
  const deepest = new Error("connect ECONNREFUSED 127.0.0.1:80");
  const middle = new TypeError("fetch failed", { cause: deepest });
  assert.equal(reasonOf(deepest), "connect ECONNREFUSED 127.0.0.1:80");
  assert.equal(
    reasonOf(new Error("the pool could not be read", { cause: middle })),
    "the pool could not be read: fetch failed: connect ECONNREFUSED " +
      "127.0.0.1:80",
  );
  assert.equal(reasonOf("the node hung up"), "the node hung up");
  assert.equal(reasonOf({ code: 4001, message: "no" }), "no");
});

test("a reason names what refused the connection where the error behind it gathers one for each address", () => {
  const cause = Object.assign(
    new AggregateError([new Error("connect ECONNREFUSED 127.0.0.1:443")]),
    { code: "ECONNREFUSED" },
  );
  assert.equal(
    reasonOf(new TypeError("fetch failed", { cause })),
    "fetch failed: connect ECONNREFUSED 127.0.0.1:443",
  );
});

test("a sentence in a reason ends with its cause, and keeps its full stop when it has none", () => {
  const cause = new TypeError("Failed to fetch");
  const sentence = "The app does not answer. Try again.";
  assert.equal(
    reasonOf(new Error(sentence, { cause })),
    "The app does not answer. Try again: Failed to fetch",
  );
  assert.equal(reasonOf(new Error(sentence)), sentence);
});

test("errors that name each other as cause give one reason of both", () => {
  const one = new Error("one");
  const other = new Error("other", { cause: one });
  one.cause = other;
  assert.equal(reasonOf(one), "one: other");
});

test("a trace is the error's stack, from its name and message on", () => {
  const error = new RangeError("too many days");
  const trace = traceOf(error);
  assert.equal(trace, error.stack);
  assert.ok(trace.startsWith("RangeError: too many days\n    at "), trace);
  assert.ok(trace.includes("error-message.test.ts"), trace);
});

test("a trace has the stack of each error behind the first, in order", () => {
  const deepest = new TypeError("no such field");
  const middle = new Error("the answer could not be read", { cause: deepest });
  const top = new Error("the pool could not be read", { cause: middle });
  assert.equal(
    traceOf(top),
    [top.stack, middle.stack, deepest.stack].join("\ncaused by: "),
  );
});

test("a cause that is no error is given as text, and ends the trace", () => {
  const error = new Error("refused", { cause: { code: 4001, message: "no" } });
  assert.equal(traceOf(error), `${error.stack ?? ""}\ncaused by: no`);
});

test("errors that name each other as cause are told of once each", () => {
  const one = new Error("one");
  const other = new Error("other", { cause: one });
  one.cause = other;
  assert.equal(
    traceOf(one),
    `${one.stack ?? ""}\ncaused by: ${other.stack ?? ""}`,
  );
});

test("a thrown value with no stack is given by its message", () => {
  assert.equal(traceOf("the node hung up"), "the node hung up");
  assert.equal(traceOf(undefined), "undefined");
  const bare = new Error("no trace");
  Object.defineProperty(bare, "stack", { value: undefined });
  assert.equal(traceOf(bare), "Error: no trace");
});
