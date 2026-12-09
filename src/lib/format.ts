/**
 * Normalizes an Indonesian WhatsApp/mobile number to E.164 digits (no "+"),
 * e.g. "0812-3456-7890" -> "6281234567890".
 *
 * Accepts "08…", "+628…", "628…" and bare "8…" forms; strips spaces, dashes,
 * dots and parentheses. Returns null when the input is not a valid Indonesian
 * mobile number (must normalize to "628…" with 10-15 digits total).
 */
export function normalizeWhatsapp(input: string): string | null {
  const stripped = input.replace(/[\s\-.()]/g, "");
  const digits = stripped.startsWith("+") ? stripped.slice(1) : stripped;
  if (!/^\d+$/.test(digits)) return null;

  let normalized: string;
  if (digits.startsWith("0")) {
    normalized = `62${digits.slice(1)}`;
  } else if (digits.startsWith("62")) {
    normalized = digits;
  } else if (digits.startsWith("8")) {
    normalized = `62${digits}`;
  } else {
    return null;
  }

  // Indonesian mobile numbers start with 8 after the country code and are
  // 10-15 digits long including the "62" prefix.
  return /^628\d{7,12}$/.test(normalized) ? normalized : null;
}

/**
 * Converts a string to a URL-safe slug: lowercase, alphanumeric and hyphens
 * only, repeated separators collapsed, leading/trailing hyphens trimmed.
 */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const rupiahFormatter = new Intl.NumberFormat("id-ID");
const rupiahShortFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 1,
});

/**
 * Formats an IDR amount with full id-ID grouping,
 * e.g. 1500000000 -> "Rp 1.500.000.000".
 */
export function formatRupiah(n: number | bigint): string {
  return `Rp ${rupiahFormatter.format(n)}`;
}

const RUPIAH_SHORT_UNITS = [
  { threshold: 1e12, suffix: " T" },
  { threshold: 1e9, suffix: " M" },
  { threshold: 1e6, suffix: " Juta" },
  { threshold: 1e3, suffix: " Ribu" },
] as const;

/**
 * Formats an IDR amount in Indonesian shorthand with a comma decimal and at
 * most one decimal digit (trailing ",0" stripped): 1500000000 -> "Rp 1,5 M",
 * 750000000 -> "Rp 750 Juta", 2000000000000 -> "Rp 2 T". Truncates rather
 * than rounds, so 999999999 -> "Rp 999,9 Juta" (never overstates a price or
 * jumps units). Amounts below 1000 are formatted in full.
 */
export function formatRupiahShort(n: number | bigint): string {
  const value = typeof n === "bigint" ? Number(n) : n;
  for (const { threshold, suffix } of RUPIAH_SHORT_UNITS) {
    if (value >= threshold) {
      // toPrecision(12) removes float noise (e.g. x.4999999999998) before
      // truncating to one decimal.
      const scaled =
        Math.trunc(Number(((value / threshold) * 10).toPrecision(12))) / 10;
      return `Rp ${rupiahShortFormatter.format(scaled)}${suffix}`;
    }
  }
  return formatRupiah(value);
}

/**
 * Price suffix for rental listings: "/bulan" or "/tahun" when purpose is
 * SEWA (defaulting to "/bulan" when the period is missing), "" otherwise.
 */
export function rentPeriodSuffix(
  purpose: "JUAL" | "SEWA",
  rentPeriod: "PER_BULAN" | "PER_TAHUN" | null,
): string {
  if (purpose !== "SEWA") return "";
  return rentPeriod === "PER_TAHUN" ? "/tahun" : "/bulan";
}

/** Price unit plus rental cadence, e.g. "/are/tahun" or "/bulan". */
export function listingPriceSuffix(
  priceUnit: string,
  purpose: "JUAL" | "SEWA",
  rentPeriod: "PER_BULAN" | "PER_TAHUN" | null,
): string {
  const unit = priceUnit === "PER_ARE" ? "/are" : "";
  return `${unit}${rentPeriodSuffix(purpose, rentPeriod)}`;
}

/** Whole words kept uppercase by {@link titleCase} (Indonesian region acronyms). */
const TITLE_CASE_ACRONYMS = new Set(["DKI", "DI"]);

/**
 * Converts an UPPERCASE Indonesian region name to Title Case for display,
 * e.g. "KOTA JAKARTA SELATAN" -> "Kota Jakarta Selatan". Capitalizes after
 * hyphens and slashes ("TOLI-TOLI" -> "Toli-Toli") but not apostrophes
 * ("HU'U" -> "Hu'u"), keeps known acronyms ("DKI JAKARTA" -> "DKI Jakarta"),
 * and collapses repeated whitespace.
 */
export function titleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (TITLE_CASE_ACRONYMS.has(word)) return word;
      return word
        .toLowerCase()
        .replace(/(^|[-/])(\p{L})/gu, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
    })
    .join(" ");
}
