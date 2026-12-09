import { describe, expect, it } from "vitest";

import { mapRow } from "@/lib/import-rumah123/row-mapper";
import type { RawRow } from "@/lib/import-rumah123/types";

const RUMAH_ROW: RawRow = {
  no: "1",
  "tipe properti": "Properti Residensial",
  kategori: "Dijual",
  "jenis properti": "Rumah",
  "id area": "12345",
  "luas tanah": "150",
  "luas bangunan": "120",
  harga: "1.500.000.000",
  "periode sewa": "",
  "judul iklan": "Rumah Asri di Saba Gianyar Siap Huni",
  "deskripsi iklan":
    "Rumah asri siap huni.\nDijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali.\nDekat pusat kota.",
  "gambar cover utama": "cover.jpg",
  "kamar tidur": "3",
  "kamar mandi": "2",
  "jumlah lantai": "1",
  carport: "1",
  sertifikat: "",
  "kondisi properti": "Bagus",
  "kondisi perabotan": "Unfurnished",
  "selling point": "",
  status: "aktif",
  "aktivasi premier": "0",
  "aktivasi featured": "0",
  "jadwal sundul": "",
  "durasi sundul": "",
};

const TANAH_ROW: RawRow = {
  no: "2",
  "tipe properti": "Properti Tanah",
  kategori: "Disewa",
  "jenis properti": "Tanah",
  "id area": "54321",
  "luas tanah": "500",
  "satuan tanah": "m2",
  harga: "50000000",
  "satuan harga": "per tahun",
  "periode sewa": "Tahunan",
  "judul iklan": "Tanah Strategis Dekat Pantai Sanur",
  "deskripsi iklan":
    "Tanah kosong siap bangun.\nDisewakan Tanah di Kec. Denpasar Selatan, Kota Denpasar, Bali.\nAkses mudah.",
  "gambar cover utama": "",
  sertifikat: "",
  "selling point": "",
  status: "aktif",
  "aktivasi premier": "0",
  "aktivasi featured": "0",
  "jadwal sundul": "",
  "durasi sundul": "",
};

describe("mapRow", () => {
  it("maps a 'rumah' row by column name: purpose, propertyType, numbers, price", () => {
    const result = mapRow("rumah", RUMAH_ROW);
    expect(result).toEqual({
      row: {
        no: "1",
        propertyType: "RUMAH",
        title: "Rumah Asri di Saba Gianyar Siap Huni",
        description: RUMAH_ROW["deskripsi iklan"],
        purpose: "JUAL",
        rentPeriod: null,
        priceIdr: BigInt(1_500_000_000),
        landAreaM2: 150,
        buildingAreaM2: 120,
        bedrooms: 3,
        bathrooms: 2,
        floors: 1,
        coverBasename: "cover.jpg",
      },
    });
  });

  it("maps a 'tanah' row: no bedrooms/bathrooms/floors, rentPeriod set for SEWA", () => {
    const result = mapRow("tanah", TANAH_ROW);
    expect(result).toEqual({
      row: {
        no: "2",
        propertyType: "TANAH",
        title: "Tanah Strategis Dekat Pantai Sanur",
        description: TANAH_ROW["deskripsi iklan"],
        purpose: "SEWA",
        rentPeriod: "PER_TAHUN",
        priceIdr: BigInt(50_000_000),
        landAreaM2: 500,
        buildingAreaM2: null,
        bedrooms: null,
        bathrooms: null,
        floors: null,
        coverBasename: null,
      },
    });
  });

  it("defaults an unrecognized/blank periode sewa to PER_BULAN for a SEWA row", () => {
    const result = mapRow("tanah", { ...TANAH_ROW, "periode sewa": "" });
    expect(result).toEqual({ row: expect.objectContaining({ rentPeriod: "PER_BULAN" }) });
  });

  it("fails when 'no' is missing", () => {
    const result = mapRow("rumah", { ...RUMAH_ROW, no: "" });
    expect(result).toEqual({ error: expect.stringContaining("no") });
  });

  it("fails when 'judul iklan' is missing", () => {
    const result = mapRow("rumah", { ...RUMAH_ROW, "judul iklan": "" });
    expect(result).toEqual({ error: expect.any(String) });
  });

  it("fails when kategori is not dijual/disewa", () => {
    const result = mapRow("rumah", { ...RUMAH_ROW, kategori: "lelang" });
    expect(result).toEqual({ error: expect.stringContaining("Kategori") });
  });

  it("fails when harga is not a valid positive number", () => {
    const result = mapRow("rumah", { ...RUMAH_ROW, harga: "abc" });
    expect(result).toEqual({ error: expect.stringContaining("Harga") });
  });

  it("tolerates thousand-separated and plain-digit harga the same way", () => {
    const a = mapRow("rumah", { ...RUMAH_ROW, harga: "1.500.000.000" });
    const b = mapRow("rumah", { ...RUMAH_ROW, harga: "1500000000" });
    expect(a).toEqual(b);
  });
});

describe("numeric parsing across both separator conventions", () => {
  // Regression: the real export imported a Rp 400 juta / 100 m2 listing as
  // Rp 40 miliar / 10.000 m2. The exporter emits raw MySQL DECIMAL values
  // ("400000000.00"), where the dot is the DECIMAL separator — but the same
  // columns are also written id-ID style ("400.000.000"), where it groups
  // thousands. Both have to come out right.
  const cases: [string, string, number][] = [
    // exporter form: decimal dot with two trailing zeros
    ["400000000.00", "100.00", 400_000_000],
    // id-ID form: dots group thousands
    ["400.000.000", "100", 400_000_000],
    // id-ID with a decimal comma
    ["400.000.000,00", "100,00", 400_000_000],
    // plain integer, as a numeric cell round-trips
    ["400000000", "100", 400_000_000],
    // en-US grouping with a decimal point
    ["400,000,000.00", "100.00", 400_000_000],
  ];

  it.each(cases)("harga %s / luas %s -> %i rupiah, 100 m2", (harga, luas, expected) => {
    const result = mapRow("tanah", {
      ...TANAH_ROW,
      harga: harga,
      "luas tanah": luas,
    });
    if ("error" in result) throw new Error(result.error);
    expect(result.row.priceIdr).toBe(BigInt(expected));
    expect(result.row.landAreaM2).toBe(100);
  });

  it("reads a single dot before three digits as thousands, not a decimal", () => {
    // "400.000" is four hundred thousand in id-ID. Reading it as 400.0 would
    // under-report by 1000x — the mirror image of the bug above.
    const result = mapRow("tanah", { ...TANAH_ROW, harga: "400.000" });
    if ("error" in result) throw new Error(result.error);
    expect(result.row.priceIdr).toBe(BigInt(400_000));
  });

  it("rejects a harga that carries no digits at all", () => {
    const result = mapRow("tanah", { ...TANAH_ROW, harga: "-" });
    expect("error" in result).toBe(true);
  });
});
