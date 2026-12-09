// Shared number parsing for the Rumah123 importer. Lives on its own because
// both the column mapper (row-mapper.ts) and the description spec parser
// (spec-block.ts) read numbers out of the same export, written the same
// inconsistent way.

/**
 * Parses a number written in either of the two conventions these cells mix.
 *
 * The exporter reads MySQL DECIMAL columns, which PHP renders with a DOT as
 * the DECIMAL separator: "400000000.00", "100.00". The same cells are also
 * routinely written in id-ID convention, where the dot GROUPS thousands and
 * the comma is the decimal separator: "400.000.000", "20.000.000,50".
 *
 * Treating every dot as grouping inflates a decimal value by 100x, which is
 * exactly what shipped — a Rp 400 juta listing imported as Rp 40 miliar, and
 * a 100 m² plot as 10.000 m². Treating every dot as a decimal point would
 * break the id-ID form just as badly, so the separator has to be inferred:
 *
 * - both present  -> whichever comes LAST is the decimal separator
 * - commas only   -> decimal when there is exactly one trailing 1-2 digits,
 *                    otherwise grouping ("1,234,567")
 * - dots only     -> grouping when there is more than one, or when a single
 *                    dot trails exactly 3 digits ("400.000" is 400 thousand,
 *                    not 400.0); otherwise a decimal point
 */
export function parseNumeric(value: string): number | null {
  const body = value.replace(/rp/i, "").replace(/[^\d.,]/g, "");
  if (!/\d/.test(body)) return null;

  const lastDot = body.lastIndexOf(".");
  const lastComma = body.lastIndexOf(",");

  let separatorIndex = -1;
  if (lastDot !== -1 && lastComma !== -1) {
    separatorIndex = Math.max(lastDot, lastComma);
  } else if (lastComma !== -1) {
    const decimals = body.length - lastComma - 1;
    if (body.indexOf(",") === lastComma && decimals >= 1 && decimals <= 2) {
      separatorIndex = lastComma;
    }
  } else if (lastDot !== -1) {
    const decimals = body.length - lastDot - 1;
    if (body.indexOf(".") === lastDot && decimals !== 3) separatorIndex = lastDot;
  }

  const whole = (separatorIndex === -1 ? body : body.slice(0, separatorIndex)).replace(
    /[^\d]/g,
    "",
  );
  const fraction =
    separatorIndex === -1 ? "" : body.slice(separatorIndex + 1).replace(/[^\d]/g, "");
  if (!whole && !fraction) return null;

  const parsed = Number(`${whole || "0"}.${fraction || "0"}`);
  return Number.isFinite(parsed) ? parsed : null;
}

