// Map expressions for the native map of Android.

/**
 * The native map of Android cannot take `null` inside an expression (the app falls with "BridgeValue
 * must be a primitive"), so `["==", x, null]` becomes `["==", ["typeof", x], "null"]`: the same
 * check, written without `null`.
 */
export function withoutNulls(expression: unknown): unknown {
  if (!Array.isArray(expression)) return expression;
  const [op, left, right] = expression as unknown[];
  if ((op === "==" || op === "!=") && expression.length === 3 && right === null) {
    return [op, ["typeof", withoutNulls(left)], "null"];
  }
  return expression.map(withoutNulls);
}
