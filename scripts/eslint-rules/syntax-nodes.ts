/**
 * Reads a syntax tree's nodes for this project's own ESLint rules
 * (`no-secret-logging.ts`, `no-digit-first-css-identifier.ts`). A
 * parser adds kinds of node ESLint's types do not list, as TypeScript's
 * does. So a rule reads a node by its kind, and a field by its name.
 *
 * @module
 */

/** A syntax node, read by its kind alone. */
export interface SyntaxNode {
  readonly type: string;
}

/**
 * Tells whether a value is a syntax node.
 *
 * @param value - Anything a node's field holds.
 * @returns Whether it is a node.
 */
function isNode(value: unknown): value is SyntaxNode {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

/**
 * Reads the nodes in a node's field.
 *
 * @param node - The node.
 * @param field - The field's name.
 * @returns The field's nodes: none, one, or a list's.
 */
export function nodesIn(node: SyntaxNode, field: string): Array<SyntaxNode> {
  const value: unknown = Reflect.get(node, field);
  const held: ReadonlyArray<unknown> = Array.isArray(value) ? value : [value];
  return held.filter(isNode);
}

/**
 * Reads a text field of a node.
 *
 * @param node - The node.
 * @param field - The field's name.
 * @returns The text, or `null` when the field holds none.
 */
export function textIn(node: SyntaxNode, field: string): string | null {
  const value: unknown = Reflect.get(node, field);
  return typeof value === "string" ? value : null;
}

/**
 * Reads the property a member expression ends in.
 *
 * @param member - The member expression.
 * @returns The property's name. `null` for one worked out as the
 *   program runs, as in `row[column]`.
 */
export function propertyName(member: SyntaxNode): string | null {
  const [property] = nodesIn(member, "property");
  if (property === undefined) {
    return null;
  }
  if (Reflect.get(member, "computed") === true) {
    return property.type === "Literal" ? textIn(property, "value") : null;
  }
  return textIn(property, "name");
}
