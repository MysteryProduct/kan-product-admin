/**
 * TASK-0400 R7: the redaction rules of the API's log scrubber
 * (kan-product-api/src/logging/scrub.ts), copied because the Admin cannot
 * import the API's source. scripts/logs/scrub-parity.test.mjs fails when a
 * rule here differs from the API's. Names and addresses written as free text
 * are not recognised by pattern, so log lines carry ids and codes only.
 */
const RULES: [RegExp, string][] = [
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[jwt]'],
  [/\b(Bearer|Basic|Token)\s+[\w.~+/=-]+/gi, '$1 [redacted]'],
  [
    /\b(password|passwd|pwd|secret|client_secret|token|access_token|refresh_token|api[_-]?key|authorization|cookie|otp|pin)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi,
    '$1$2[redacted]',
  ],
  [/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/(?<![\w.-])\+?(?:\d[ -]?){8,18}\d(?![\w])/g, '[number]'],
];

export function scrub(text: string): string {
  let out = text;
  for (const [pattern, replacement] of RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
