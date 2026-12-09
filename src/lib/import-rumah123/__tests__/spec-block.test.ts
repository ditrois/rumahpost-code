import { describe, expect, it } from "vitest";

import { parseSpecBlock } from "@/lib/import-rumah123/spec-block";

// The description below is copied verbatim from the listing that
// ditrois/property#891 actually produced, blank lines and all — the detail
// fields it carries had no column in the sheet and were lost on import.
const REAL_DESCRIPTION = [
  "Tanah 1 Are di Selatan Pasar Sukawati, Gianyar",
  "",
  "Dijual Tanah Milik Pribadi di Sukawati, Sukawati, Kabupaten Gianyar, Bali",
  "",
  "- Harga: Rp 400.000.000 (Rp 400.000.000 per are)",
  "- Luas Tanah: 100.00 m²",
  "- Akses Jalan: Motor",
  "- Posisi Hook",
  "- Zona: Kuning",
  "- Pajak: Masing masing",
  "- Sertifikat: SHM",
  "",
  "Keunggulan:",
  "- 3 menit ke pasar sukawati",
  "- 3 menit ke pasar guwang",
  "- 14 menit ke bypass Ida Bagus Mantra",
].join("\n");

describe("parseSpecBlock", () => {
  it("recovers every detail field from the real export", () => {
    expect(parseSpecBlock(REAL_DESCRIPTION, "TANAH")).toEqual({
      priceUnit: "PER_ARE",
      // The `sertifikat` column is blank by design; this is the only place
      // the value exists.
      certificate: "SHM",
      roadAccess: "MOTOR",
      isCorner: true,
      landZone: "KUNING",
      waterSource: null,
      facingDirections: [],
      roadWidthM: null,
      frontageWidthM: null,
      landLengthM: null,
      electricityVa: null,
      carportCapacity: null,
      sellingPoints: [
        "3 menit ke pasar sukawati",
        "3 menit ke pasar guwang",
        "14 menit ke bypass Ida Bagus Mantra",
      ],
    });
  });

  it("does not read spec bullets as selling points, or the reverse", () => {
    // Both are "- ..." lines; only the "Keunggulan:" heading separates them.
    const details = parseSpecBlock(REAL_DESCRIPTION, "TANAH");
    expect(details.sellingPoints).not.toContain("Sertifikat: SHM");
    expect(details.sellingPoints).toHaveLength(3);
  });

  it("reads the full spec vocabulary the exporter can emit", () => {
    const description = [
      "Judul.",
      "",
      "Dijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali",
      "",
      "- Carport: 2",
      "- Daya Listrik: 2200",
      "- Sumber Air: PDAM",
      "- Hadap: Timur Laut, Barat",
      "- Lebar Jalan: 4",
      "- Akses Jalan: Jalan Setapak",
      "- Lebar Depan: 12.5",
      "- Panjang: 20",
    ].join("\n");

    expect(parseSpecBlock(description, "RUMAH")).toMatchObject({
      carportCapacity: 2,
      electricityVa: 2200,
      waterSource: "PDAM",
      facingDirections: ["TIMUR_LAUT", "BARAT"],
      roadWidthM: 4,
      roadAccess: "JALAN_SETAPAK",
      frontageWidthM: 12.5,
      landLengthM: 20,
    });
  });

  it("keeps land-only fields off non-land listings, as the form requires", () => {
    // listingSchema rejects PER_ARE pricing and a land zone on anything that
    // is not TANAH, so importing them would create rows the edit form would
    // refuse to save.
    const description = [
      "Judul.",
      "",
      "Dijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali",
      "",
      "- Harga: Rp 400.000.000 (Rp 400.000.000 per are)",
      "- Zona: Kuning",
    ].join("\n");

    expect(parseSpecBlock(description, "RUMAH")).toMatchObject({
      priceUnit: "GLOBAL",
      landZone: null,
    });
  });

  it("drops values outside the vocabulary rather than guessing", () => {
    const description = [
      "Judul.",
      "",
      "Dijual Tanah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali",
      "",
      "- Akses Jalan: Helikopter",
      "- Zona: Emas",
      "- Sumber Air: Embun Pagi",
      "- Hadap: Ke Dalam",
      "- Sertifikat: Girik",
    ].join("\n");

    expect(parseSpecBlock(description, "TANAH")).toMatchObject({
      roadAccess: null,
      landZone: null,
      waterSource: null,
      facingDirections: [],
      // The exporter only ever writes SHM; anything else is not trusted.
      certificate: null,
    });
  });

  it("drops numbers the manual form would have rejected", () => {
    const description = [
      "Judul.",
      "",
      "Dijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali",
      "",
      "- Lebar Jalan: 500",
      "- Carport: 900",
      "- Daya Listrik: 99000000",
    ].join("\n");

    expect(parseSpecBlock(description, "RUMAH")).toMatchObject({
      roadWidthM: null,
      carportCapacity: null,
      electricityVa: null,
    });
  });

  it("caps selling points at the manual form's limit of 10", () => {
    const description = [
      "Judul.",
      "",
      "Dijual Tanah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali",
      "",
      "Keunggulan:",
      ...Array.from({ length: 14 }, (_, i) => `- Keunggulan ${i + 1}`),
    ].join("\n");

    expect(parseSpecBlock(description, "TANAH").sellingPoints).toHaveLength(10);
  });

  it("returns empty details for a description with no spec block at all", () => {
    expect(parseSpecBlock("Judul.\n\nDijual Tanah di Saba, Kab. Gianyar, Bali", "TANAH")).toEqual({
      priceUnit: "GLOBAL",
      certificate: null,
      roadAccess: null,
      isCorner: null,
      landZone: null,
      waterSource: null,
      facingDirections: [],
      roadWidthM: null,
      frontageWidthM: null,
      landLengthM: null,
      electricityVa: null,
      carportCapacity: null,
      sellingPoints: [],
    });
  });
});
