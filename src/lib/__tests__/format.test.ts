import { describe, it, expect } from "vitest";
import {
  formatRupiah,
  formatRupiahShort,
  listingPriceSuffix,
  normalizeWhatsapp,
  rentPeriodSuffix,
  slugify,
  titleCase,
} from "../format";

describe("normalizeWhatsapp()", () => {
  it("normalizes local 08 form with dashes", () => {
    expect(normalizeWhatsapp("0812-3456-7890")).toBe("6281234567890");
  });

  it("normalizes international +62 form with spaces", () => {
    expect(normalizeWhatsapp("+62 812 3456 7890")).toBe("6281234567890");
  });

  it("passes through 62-prefixed digits", () => {
    expect(normalizeWhatsapp("6281234567890")).toBe("6281234567890");
  });

  it("normalizes bare 8-prefixed form", () => {
    expect(normalizeWhatsapp("81234567890")).toBe("6281234567890");
  });

  it("strips dots and parentheses", () => {
    expect(normalizeWhatsapp("(0812) 3456.7890")).toBe("6281234567890");
  });

  it("returns null for garbage input", () => {
    expect(normalizeWhatsapp("bukan nomor")).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(normalizeWhatsapp("")).toBeNull();
  });

  it("returns null when too short", () => {
    expect(normalizeWhatsapp("0812345")).toBeNull();
  });

  it("returns null when too long", () => {
    expect(normalizeWhatsapp("628123456789012345")).toBeNull();
  });

  it("returns null for non-mobile (not 8-prefixed) numbers", () => {
    expect(normalizeWhatsapp("0217654321")).toBeNull();
  });
});

describe("slugify()", () => {
  it("lowercases and replaces spaces with hyphens", () => {
    expect(slugify("Budi Santoso")).toBe("budi-santoso");
  });

  it("strips non-alphanumeric characters", () => {
    expect(slugify("Agén Prôpérti! (Jakarta)")).toBe("ag-n-pr-p-rti-jakarta");
  });

  it("collapses repeated separators", () => {
    expect(slugify("a  --  b")).toBe("a-b");
  });

  it("trims leading and trailing hyphens", () => {
    expect(slugify("  -hello- ")).toBe("hello");
  });

  it("keeps digits", () => {
    expect(slugify("Properti 88")).toBe("properti-88");
  });

  it("returns empty string for input with no usable characters", () => {
    expect(slugify("!!!")).toBe("");
  });
});

describe("titleCase()", () => {
  it("title-cases an UPPERCASE city name", () => {
    expect(titleCase("KOTA JAKARTA SELATAN")).toBe("Kota Jakarta Selatan");
  });

  it("title-cases a kabupaten name", () => {
    expect(titleCase("KEPULAUAN SERIBU")).toBe("Kepulauan Seribu");
  });

  it("keeps the DKI acronym uppercase", () => {
    expect(titleCase("DKI JAKARTA")).toBe("DKI Jakarta");
  });

  it("keeps the DI acronym uppercase", () => {
    expect(titleCase("DI YOGYAKARTA")).toBe("DI Yogyakarta");
  });

  it("capitalizes after hyphens", () => {
    expect(titleCase("KABUPATEN TOLI-TOLI")).toBe("Kabupaten Toli-Toli");
  });

  it("capitalizes after slashes", () => {
    expect(titleCase("TIRO/TRUSEB")).toBe("Tiro/Truseb");
  });

  it("does not capitalize after apostrophes", () => {
    expect(titleCase("HU'U")).toBe("Hu'u");
  });

  it("collapses repeated whitespace", () => {
    expect(titleCase("SOMOLO -  MOLO")).toBe("Somolo - Molo");
  });
});

describe("formatRupiah()", () => {
  it("formats with full id-ID grouping", () => {
    expect(formatRupiah(1500000000)).toBe("Rp 1.500.000.000");
  });

  it("formats small amounts", () => {
    expect(formatRupiah(500)).toBe("Rp 500");
  });

  it("formats zero", () => {
    expect(formatRupiah(0)).toBe("Rp 0");
  });

  it("accepts bigint", () => {
    // BigInt() call form: tsconfig targets ES2017, which disallows literals.
    expect(formatRupiah(BigInt("2000000000000"))).toBe("Rp 2.000.000.000.000");
  });
});

describe("formatRupiahShort()", () => {
  it("formats miliar with comma decimal", () => {
    expect(formatRupiahShort(1500000000)).toBe("Rp 1,5 M");
  });

  it("formats juta without trailing ,0", () => {
    expect(formatRupiahShort(750000000)).toBe("Rp 750 Juta");
  });

  it("formats triliun", () => {
    expect(formatRupiahShort(2000000000000)).toBe("Rp 2 T");
  });

  it("formats triliun with decimal", () => {
    expect(formatRupiahShort(1500000000000)).toBe("Rp 1,5 T");
  });

  it("formats ribu", () => {
    expect(formatRupiahShort(500000)).toBe("Rp 500 Ribu");
  });

  it("stays in juta at the 999999999 boundary (truncates, never rounds up a unit)", () => {
    expect(formatRupiahShort(999999999)).toBe("Rp 999,9 Juta");
  });

  it("keeps at most one decimal", () => {
    expect(formatRupiahShort(1250000000)).toBe("Rp 1,2 M");
  });

  it("formats amounts below one thousand in full", () => {
    expect(formatRupiahShort(999)).toBe("Rp 999");
  });

  it("accepts bigint", () => {
    expect(formatRupiahShort(BigInt("1500000000"))).toBe("Rp 1,5 M");
  });
});

describe("rentPeriodSuffix()", () => {
  it("is empty for JUAL", () => {
    expect(rentPeriodSuffix("JUAL", null)).toBe("");
    expect(rentPeriodSuffix("JUAL", "PER_BULAN")).toBe("");
  });

  it("maps SEWA periods", () => {
    expect(rentPeriodSuffix("SEWA", "PER_BULAN")).toBe("/bulan");
    expect(rentPeriodSuffix("SEWA", "PER_TAHUN")).toBe("/tahun");
  });
});

describe("listingPriceSuffix()", () => {
  it("combines a per-are unit with rental cadence", () => {
    expect(listingPriceSuffix("PER_ARE", "SEWA", "PER_TAHUN")).toBe(
      "/are/tahun",
    );
  });

  it("keeps global sale prices without a suffix", () => {
    expect(listingPriceSuffix("GLOBAL", "JUAL", null)).toBe("");
  });
});
