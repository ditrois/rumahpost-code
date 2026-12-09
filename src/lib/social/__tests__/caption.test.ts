import { SocialPlatform } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
  composeCaption,
  tiktokSettings,
  truncateAtWord,
  youtubeTitle,
  type CaptionListing,
} from "@/lib/social/caption";
import { CAPTION_LIMITS } from "@/lib/social/platforms";

const URL = "https://propertiku.example/properti/rumah-mewah-abc123";

/** A fully-populated JUAL listing (the template's happy path). */
function fullListing(overrides: Partial<CaptionListing> = {}): CaptionListing {
  return {
    title: "Rumah Mewah 2 Lantai Siap Huni",
    purpose: "JUAL",
    rentPeriod: null,
    propertyType: "RUMAH",
    bedrooms: 3,
    bathrooms: 2,
    landAreaM2: 120,
    buildingAreaM2: 90,
    certificate: "SHM",
    priceIdr: 1_500_000_000,
    priceUnit: "GLOBAL",
    districtName: "Kebayoran Baru",
    cityName: "Kota Jakarta Selatan",
    provinceName: "DKI Jakarta",
    description:
      "Rumah dua lantai dengan taman luas, dekat sekolah internasional dan akses tol.",
    ...overrides,
  };
}

/**
 * Maximal listing: very long title/description plus absurdly long region
 * names (the headline is template-built, so only location names stretch it).
 */
function maximalListing(): CaptionListing {
  return fullListing({
    title: "Rumah Super Mewah ".repeat(12).trim(),
    description: "Lingkungan asri dan bebas banjir sepanjang tahun. ".repeat(120),
    districtName: "Kecamatan Dengan Nama Panjang ".repeat(6).trim(),
    cityName: `Kota ${"Nama Kota Panjang ".repeat(6).trim()}`,
  });
}

describe("composeCaption — base template", () => {
  it("renders every segment for a full JUAL listing", () => {
    const caption = composeCaption(fullListing(), "FACEBOOK");
    expect(caption).toBe(
      [
        "Dijual Rumah 3 KT / 2 KM di Kebayoran Baru, Jakarta Selatan",
        "LT 120 m² | LB 90 m² | SHM",
        "Harga: Rp 1,5 M",
        "",
        "Rumah dua lantai dengan taman luas, dekat sekolah internasional dan akses tol.",
        "",
        "#rumahdijual #properti #jakartaselatan #rumah",
      ].join("\n"),
    );
  });

  it("uses Disewakan, a rent-period suffix and #rumahdisewa for SEWA", () => {
    const caption = composeCaption(
      fullListing({
        purpose: "SEWA",
        rentPeriod: "PER_BULAN",
        priceIdr: 5_000_000,
      }),
      "FACEBOOK",
    );
    expect(caption).toContain("Disewakan Rumah");
    expect(caption).toContain("Harga: Rp 5 Juta/bulan");
    expect(caption).toContain("#rumahdisewa");
    expect(caption).not.toContain("#rumahdijual");
  });

  it("uses /tahun for yearly rent", () => {
    const caption = composeCaption(
      fullListing({ purpose: "SEWA", rentPeriod: "PER_TAHUN" }),
      "FACEBOOK",
    );
    expect(caption).toContain("/tahun");
  });

  it("uses /are for land priced per are", () => {
    const caption = composeCaption(
      fullListing({ propertyType: "TANAH", priceUnit: "PER_ARE" }),
      "FACEBOOK",
    );
    expect(caption).toContain("Harga: Rp 1,5 M/are");
  });

  it("never renders KT/KM for TANAH", () => {
    const caption = composeCaption(
      fullListing({
        propertyType: "TANAH",
        bedrooms: null,
        bathrooms: null,
        buildingAreaM2: null,
      }),
      "FACEBOOK",
    );
    expect(caption).toContain("Dijual Tanah di Kebayoran Baru");
    expect(caption).not.toContain("KT");
    expect(caption).not.toContain("KM");
    expect(caption).toContain("LT 120 m²");
    expect(caption).not.toContain("LB");
    expect(caption).toContain("#tanah");
  });

  it("omits missing segments without dangling separators", () => {
    const caption = composeCaption(
      fullListing({
        bedrooms: null,
        bathrooms: null,
        landAreaM2: null,
        buildingAreaM2: null,
        certificate: null,
        districtName: null,
      }),
      "FACEBOOK",
    );
    expect(caption).toContain("Dijual Rumah di Jakarta Selatan");
    expect(caption).not.toContain("|");
    expect(caption).not.toContain(",  ");
    expect(caption).not.toMatch(/\n{3,}/);
    // No specs line at all: headline is directly followed by the price.
    expect(caption).toContain(
      "Dijual Rumah di Jakarta Selatan\nHarga: Rp 1,5 M",
    );
  });

  it("renders only bedrooms when bathrooms are missing", () => {
    const caption = composeCaption(fullListing({ bathrooms: null }), "FACEBOOK");
    expect(caption).toContain("Rumah 3 KT di");
    expect(caption).not.toContain("KM");
  });

  it("skips the LAINNYA certificate (not meaningful in a caption)", () => {
    const caption = composeCaption(
      fullListing({ certificate: "LAINNYA" }),
      "FACEBOOK",
    );
    expect(caption).toContain("LT 120 m² | LB 90 m²\n");
  });

  it("truncates the description excerpt at a word boundary within 200 chars", () => {
    const caption = composeCaption(
      fullListing({ description: "kata panjang ".repeat(40) }),
      "FACEBOOK",
    );
    const excerpt = caption.split("\n\n")[1]!;
    expect(excerpt.length).toBeLessThanOrEqual(200);
    expect(excerpt.endsWith("…")).toBe(true);
    // Word boundary: no chopped word right before the ellipsis.
    expect(excerpt).not.toMatch(/kat…$/);
  });
});

describe("truncateAtWord", () => {
  it("returns the text unchanged when it fits", () => {
    expect(truncateAtWord("Rumah Mewah", 20)).toBe("Rumah Mewah");
  });

  it("cuts at a word boundary and appends an ellipsis", () => {
    const result = truncateAtWord("Rumah Mewah Dua Lantai Siap Huni", 20);
    expect(result.length).toBeLessThanOrEqual(20);
    expect(result).toBe("Rumah Mewah Dua…");
  });

  it("degrades to the bare ellipsis on a zero budget", () => {
    expect(truncateAtWord("Rumah Mewah", 0)).toBe("…");
  });

  it("degrades to the bare ellipsis on a negative budget", () => {
    // Defensive: must never slice with a negative index.
    expect(truncateAtWord("Rumah Mewah", -42)).toBe("…");
  });
});

describe("composeCaption — per-platform limits", () => {
  it("stays within every platform limit for a maximal listing", () => {
    for (const platform of Object.values(SocialPlatform)) {
      const caption = composeCaption(maximalListing(), platform);
      expect(caption.length, platform).toBeLessThanOrEqual(
        CAPTION_LIMITS[platform],
      );
    }
  });

  it("never puts a link in the caption on any platform", () => {
    // Links are stripped or reach-penalised on these platforms, and they
    // were eating the budget on the two tightest (X at 280, Threads at 500).
    for (const platform of Object.values(SocialPlatform)) {
      const caption = composeCaption(maximalListing(), platform);
      expect(caption, platform).not.toContain("http");
      expect(caption, platform).not.toContain(URL);
    }
  });

  it("drops the description before the headline (THREADS)", () => {
    // Long title pushes header + 200-char excerpt past 500: the excerpt must
    // go while the headline survives.
    const caption = composeCaption(maximalListing(), "THREADS");
    expect(caption.length).toBeLessThanOrEqual(500);
    expect(caption).not.toContain("Lingkungan asri");
    expect(caption).toContain("Dijual Rumah");
  });

  it("keeps the full base caption on long-limit platforms", () => {
    const caption = composeCaption(fullListing(), "INSTAGRAM");
    expect(caption).toContain("Rumah dua lantai dengan taman luas");
  });

  it("builds the compact single-line Twitter variant", () => {
    const caption = composeCaption(fullListing(), "TWITTER");
    expect(caption).toBe("Dijual Rumah di Jakarta Selatan — Rp 1,5 M. #properti");
    expect(caption).not.toContain("\n");
  });

  it("keeps Twitter under 280 with an absurdly long city name", () => {
    const caption = composeCaption(
      maximalListing(),
      "TWITTER",
    );
    expect(caption.length).toBeLessThanOrEqual(280);
    expect(caption).not.toContain("http");
  });
});

describe("youtubeTitle", () => {
  it("builds the short title with bedrooms and district", () => {
    expect(youtubeTitle(fullListing())).toBe(
      "Dijual Rumah 3 KT di Kebayoran Baru - Rp 1,5 M",
    );
  });

  it("falls back to the city when there is no district", () => {
    expect(youtubeTitle(fullListing({ districtName: null }))).toBe(
      "Dijual Rumah 3 KT di Jakarta Selatan - Rp 1,5 M",
    );
  });

  it("omits KT for TANAH", () => {
    expect(
      youtubeTitle(fullListing({ propertyType: "TANAH", bedrooms: null })),
    ).toBe("Dijual Tanah di Kebayoran Baru - Rp 1,5 M");
  });

  it("stays within 100 chars for a maximal listing", () => {
    const title = youtubeTitle(
      fullListing({ districtName: "Kecamatan Dengan Nama Yang Sangat Sangat Sangat Sangat Sangat Sangat Sangat Panjang Sekali Sekali" }),
    );
    expect(title.length).toBeLessThanOrEqual(100);
  });
});

describe("tiktokSettings", () => {
  it("returns the exact required TikTok compliance settings", () => {
    expect(tiktokSettings()).toEqual({
      privacy_level: "PUBLIC_TO_EVERYONE",
      allow_comment: true,
      content_preview_confirmed: true,
      express_consent_given: true,
    });
  });
});
