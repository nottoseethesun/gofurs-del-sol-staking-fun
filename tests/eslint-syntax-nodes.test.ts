/**
 * Tests of how this project's own ESLint rules read a syntax tree
 * (`scripts/eslint-rules/syntax-nodes.ts`): the nodes in a node's
 * field, a field's text, and the property a member expression ends in.
 * The nodes here are written as a parser hands them to a rule, with
 * the fields the readers look at.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  nodesIn,
  propertyName,
  textIn,
  type SyntaxNode,
} from "../scripts/eslint-rules/syntax-nodes.ts";

/**
 * Writes a member expression, as `row.id`, `row["id"]` or `row[key]`.
 *
 * @param property - The node after the dot, or in the brackets.
 * @param computed - Whether it stands in brackets.
 * @returns The member expression.
 */
function member(property: unknown, computed: boolean): SyntaxNode {
  const node = {
    type: "MemberExpression",
    object: { type: "Identifier", name: "row" },
    property,
    computed,
  };
  return node;
}

describe("the nodes in a node's field", () => {
  test("are the one node the field holds", () => {
    const argument = { type: "Identifier", name: "count" };
    const node = { type: "AwaitExpression", argument };
    assert.deepEqual(nodesIn(node, "argument"), [argument]);
  });

  test("are each node of a list, in its order, a hole left out", () => {
    const first = { type: "Literal", value: "a" };
    const second = { type: "Identifier", name: "b" };
    const node = { type: "ArrayExpression", elements: [first, null, second] };
    assert.deepEqual(nodesIn(node, "elements"), [first, second]);
  });

  test("are none for a field that is not there, or that holds no node", () => {
    const node = {
      type: "Literal",
      value: "text",
      raw: '"text"',
      range: [0, 6],
      loc: { start: { line: 1, column: 0 } },
      regex: null,
      empty: [],
    };
    for (const field of [
      "missing",
      "value",
      "range",
      "loc",
      "regex",
      "empty",
    ]) {
      assert.deepEqual(nodesIn(node, field), [], field);
    }
  });

  test("are told by a kind that is a text", () => {
    const node = {
      type: "Program",
      body: [{ type: 7 }, { kind: "Literal" }, "Literal", { type: "Literal" }],
    };
    assert.deepEqual(nodesIn(node, "body"), [{ type: "Literal" }]);
  });
});

describe("a text field of a node", () => {
  test("is the text it holds, an empty one too", () => {
    const node = { type: "Identifier", name: "count", empty: "" };
    assert.equal(textIn(node, "name"), "count");
    assert.equal(textIn(node, "empty"), "");
    assert.equal(textIn(node, "type"), "Identifier");
  });

  test("is nothing for a field that is not there, or that holds no text", () => {
    const node = {
      type: "Literal",
      number: 9,
      flag: true,
      none: null,
      inner: { type: "Identifier", name: "count" },
      list: ["a"],
    };
    for (const field of [
      "missing",
      "number",
      "flag",
      "none",
      "inner",
      "list",
    ]) {
      assert.equal(textIn(node, field), null, field);
    }
  });
});

describe("the property a member expression ends in", () => {
  test("is the name after the dot", () => {
    const plain = member({ type: "Identifier", name: "classList" }, false);
    assert.equal(propertyName(plain), "classList");
  });

  test("is a private name, without its hash", () => {
    const hidden = member(
      { type: "PrivateIdentifier", name: "password" },
      false,
    );
    assert.equal(propertyName(hidden), "password");
  });

  test("is the text written in the brackets", () => {
    const written = member({ type: "Literal", value: "id" }, true);
    assert.equal(propertyName(written), "id");
  });

  test("is nothing for one worked out as the program runs", () => {
    const byName = member({ type: "Identifier", name: "key" }, true);
    const byNumber = member({ type: "Literal", value: 0 }, true);
    const byTemplate = member({ type: "TemplateLiteral", quasis: [] }, true);
    assert.equal(propertyName(byName), null);
    assert.equal(propertyName(byNumber), null);
    assert.equal(propertyName(byTemplate), null);
  });

  test("is nothing for a node with no property", () => {
    assert.equal(propertyName({ type: "MemberExpression" }), null);
    assert.equal(propertyName(member(null, false)), null);
    assert.equal(
      propertyName(member({ type: "Literal", value: 9 }, false)),
      null,
    );
  });
});
