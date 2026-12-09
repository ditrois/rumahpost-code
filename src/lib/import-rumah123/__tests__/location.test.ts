import { describe, expect, it } from "vitest";

import {
  buildAddress,
  normalizeLocationParts,
  parseLocationLine,
} from "@/lib/import-rumah123/location";

describe("parseLocationLine", () => {
  // The exporter joins description sections with a BLANK line (title, then
  // location, then specs), so these fixtures keep that spacing — reading a
  // fixed line index lands on the separator, which is how a real export
  // failed to import.
  it("parses the verified rumah123 example (village, Kec., Kab., province)", () => {
    const description =
      "Rumah asri siap huni.\n\nDijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali.\n\n- Harga: Rp 1.000.000.000";

    expect(parseLocationLine(description)).toEqual({
      village: "Saba",
      district: "Kec. Blahbatuh",
      city: "Kab. Gianyar",
      province: "Bali",
    });
  });

  it("parses a Kota (not Kabupaten) city without a leaf village", () => {
    const description =
      "Judul.\n\nDisewakan Ruko di Kec. Denpasar Barat, Kota Denpasar, Bali.\n\nBaris ketiga.";

    expect(parseLocationLine(description)).toEqual({
      village: null,
      district: "Kec. Denpasar Barat",
      city: "Kota Denpasar",
      province: "Bali",
    });
  });

  it("returns null for a single line that is not a location line", () => {
    expect(parseLocationLine("Hanya satu baris deskripsi tanpa lokasi.")).toBeNull();
  });

  it("returns null when no line carries a ' di ' marker", () => {
    const description = "Judul.\n\nBaris kedua tanpa penanda lokasi sama sekali.\n\nBaris ketiga.";
    expect(parseLocationLine(description)).toBeNull();
  });

  // Regression: ditrois/property#891. This exact export imported as "failed"
  // because the parser read a fixed line index (landing on the blank
  // separator), only recognised the abbreviated "Kab.", and required a
  // "Kec." prefix to find the district — this chain has none of the three.
  it("parses a real export: spelled-out Kabupaten, no Kec. prefix, blank-line sections", () => {
    const description =
      "Tanah 1 Are di Selatan Pasar Sukawati, Gianyar\n\n" +
      "Dijual Tanah di Sukawati, Sukawati, Kabupaten Gianyar, Bali\n\n" +
      "- Harga: Rp 500.000.000\n- Luas Tanah: 100 m²";

    expect(parseLocationLine(description)).toEqual({
      village: "Sukawati",
      district: "Sukawati",
      city: "Kabupaten Gianyar",
      province: "Bali",
    });
  });

  it("does not mistake a title containing ' di ' for the location line", () => {
    // The title alone would parse into "Selatan Pasar Sukawati, Gianyar" —
    // a place that does not exist. Line 0 is skipped for exactly this.
    const description = "Tanah 1 Are di Selatan Pasar Sukawati, Gianyar\n\nTanpa lokasi.";
    expect(parseLocationLine(description)).toBeNull();
  });

  it("reads an untitled description whose first line IS the location line", () => {
    expect(parseLocationLine("Dijual Tanah di Sukawati, Kabupaten Gianyar, Bali")).toEqual({
      village: null,
      district: "Sukawati",
      city: "Kabupaten Gianyar",
      province: "Bali",
    });
  });

  it("falls back to leaf-to-root position when no segment carries a prefix", () => {
    // Nothing anchors the city, so the last segment is the province and the
    // one before it the city. A chain this shape may well be wrong, but it
    // fails later at resolution (province/city are looked up by name and
    // scoped hierarchically) rather than being silently dropped here.
    const description = "Judul.\n\nDijual Rumah di Saba, Blahbatuh, Bali.";
    expect(parseLocationLine(description)).toEqual({
      village: null,
      district: "Saba",
      city: "Blahbatuh",
      province: "Bali",
    });
  });
});

describe("normalizeLocationParts", () => {
  it("expands 'Kab.' to 'Kabupaten', strips 'Kec.', and keeps 'Kota' as-is", () => {
    expect(
      normalizeLocationParts({
        village: "Saba",
        district: "Kec. Blahbatuh",
        city: "Kab. Gianyar",
        province: "Bali",
      }),
    ).toEqual({
      village: "Saba",
      district: "Blahbatuh",
      city: "Kabupaten Gianyar",
      province: "Bali",
    });
  });

  it("leaves an already spelled-out 'Kabupaten' unchanged", () => {
    expect(
      normalizeLocationParts({
        village: "Sukawati",
        district: "Sukawati",
        city: "Kabupaten Gianyar",
        province: "Bali",
      }),
    ).toEqual({
      village: "Sukawati",
      district: "Sukawati",
      city: "Kabupaten Gianyar",
      province: "Bali",
    });
  });

  it("keeps a 'Kota' city unchanged", () => {
    expect(
      normalizeLocationParts({
        village: null,
        district: "Kec. Denpasar Barat",
        city: "Kota Denpasar",
        province: "Bali",
      }),
    ).toEqual({
      village: null,
      district: "Denpasar Barat",
      city: "Kota Denpasar",
      province: "Bali",
    });
  });

  it("passes through nulls", () => {
    expect(
      normalizeLocationParts({ village: null, district: null, city: null, province: null }),
    ).toEqual({ village: null, district: null, city: null, province: null });
  });
});

describe("buildAddress", () => {
  it("joins leaf to root, comma-separated, re-adding the 'Kec.' prefix", () => {
    expect(
      buildAddress({
        village: "Saba",
        district: "Blahbatuh",
        city: "Kabupaten Gianyar",
        province: "Bali",
      }),
    ).toBe("Saba, Kec. Blahbatuh, Kabupaten Gianyar, Bali");
  });

  it("skips missing parts", () => {
    expect(
      buildAddress({ village: null, district: null, city: "Kota Denpasar", province: "Bali" }),
    ).toBe("Kota Denpasar, Bali");
  });
});
