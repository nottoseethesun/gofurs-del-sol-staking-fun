/**
 * Tests for the message of anything thrown (`lib/error-message.ts`).
 * JavaScript lets any value be thrown, so a log line or a reply must
 * make text of each: an `Error`'s own message, the message of a plain
 * object that carries one, as a browser wallet throws, or the value as
 * text.
 *
 * @module
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { messageOf } from "../lib/error-message.ts";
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
