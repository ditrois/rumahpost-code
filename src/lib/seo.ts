/**
 * JSON serialization for inline <script type="application/ld+json"> tags.
 *
 * JSON.stringify does not escape `<`, so agent-controlled text containing
 * `</script><script>…` would terminate the script tag and execute on the
 * public page (stored XSS). Escaping `<`, `>`, and `&` as \uXXXX removes
 * every character the HTML parser cares about while staying valid JSON —
 * JSON.parse yields the exact original value.
 */
export function safeJsonLdString(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/&/g, "\\u0026")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");
}
