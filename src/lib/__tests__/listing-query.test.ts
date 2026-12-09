import { describe, expect, it } from "vitest";

import {
  browseFiltersSchema,
  buildListingQuery,
  LISTINGS_PAGE_SIZE,
} from "@/lib/listing-query";

const defaultFilters = browseFiltersSchema.parse({});

describe("browseFiltersSchema", () => {
  it("defaults everything on empty params", () => {
    expect(defaultFilters).toEqual({
      urutkan: "terbaru",
      halaman: 1,
    });
  });

  it("parses every supported filter", () => {
    expect(
      browseFiltersSchema.parse({
        kecamatan: "kebayoran-baru",
        "harga-min": "500000000",
        "harga-max": "2000000000",
        kamar: "3",
        km: "2",
        "lt-min": "100",
        "lb-min": "80",
        sertifikat: "SHM",
        urutkan: "harga-terendah",
        halaman: "2",
      }),
    ).toEqual({
      kecamatan: "kebayoran-baru",
      "harga-min": 500000000,
      "harga-max": 2000000000,
      kamar: 3,
      km: 2,
      "lt-min": 100,
      "lb-min": 80,
      sertifikat: "SHM",
      urutkan: "harga-terendah",
      halaman: 2,
    });
  });

  it("defaults invalid values instead of throwing", () => {
    expect(
      browseFiltersSchema.parse({
        kecamatan: "  ",
        "harga-min": "abc",
        "harga-max": "-5",
        kamar: "1.5",
        km: ["2", "3"],
        "lt-min": "",
        sertifikat: "BUKAN_SERTIFIKAT",
        urutkan: "termurah",
        halaman: "0",
      }),
    ).toEqual({
      urutkan: "terbaru",
      halaman: 1,
    });
    expect(browseFiltersSchema.parse({ halaman: "abc" }).halaman).toBe(1);
    expect(browseFiltersSchema.parse({ halaman: "-3" }).halaman).toBe(1);
  });
});

describe("buildListingQuery", () => {
  it("always restricts to PUBLISHED with page size 24", () => {
    const query = buildListingQuery({ purpose: "JUAL", filters: defaultFilters });
    expect(query).toEqual({
      where: { status: "PUBLISHED", purpose: "JUAL" },
      orderBy: [{ publishedAt: "desc" }],
      skip: 0,
      take: LISTINGS_PAGE_SIZE,
    });
    expect(LISTINGS_PAGE_SIZE).toBe(24);
  });

  it("omits purpose when not given (used by /cari)", () => {
    const { where } = buildListingQuery({ filters: defaultFilters });
    expect(where).toEqual({ status: "PUBLISHED" });
  });

  it("maps propertyType, cityId and districtId", () => {
    const { where } = buildListingQuery({
      purpose: "SEWA",
      propertyType: "APARTEMEN",
      cityId: "3171",
      districtId: "3171010",
      filters: defaultFilters,
    });
    expect(where).toEqual({
      status: "PUBLISHED",
      purpose: "SEWA",
      propertyType: "APARTEMEN",
      cityId: "3171",
      districtId: "3171010",
    });
  });

  it("maps the kecamatan slug to a district relation filter", () => {
    const { where } = buildListingQuery({
      purpose: "JUAL",
      cityId: "3171",
      filters: browseFiltersSchema.parse({ kecamatan: "kebayoran-baru" }),
    });
    expect(where.district).toEqual({ is: { slug: "kebayoran-baru" } });
    expect(where.districtId).toBeUndefined();
  });

  it("prefers an explicit districtId over the kecamatan slug", () => {
    const { where } = buildListingQuery({
      purpose: "JUAL",
      districtId: "3171010",
      filters: browseFiltersSchema.parse({ kecamatan: "kebayoran-baru" }),
    });
    expect(where.districtId).toBe("3171010");
    expect(where.district).toBeUndefined();
  });

  it("maps price bounds onto a single priceIdr filter", () => {
    expect(
      buildListingQuery({
        purpose: "JUAL",
        filters: browseFiltersSchema.parse({ "harga-min": "500000000" }),
      }).where.priceIdr,
    ).toEqual({ gte: 500000000 });
    expect(
      buildListingQuery({
        purpose: "JUAL",
        filters: browseFiltersSchema.parse({ "harga-max": "1000000000" }),
      }).where.priceIdr,
    ).toEqual({ lte: 1000000000 });
    expect(
      buildListingQuery({
        purpose: "JUAL",
        filters: browseFiltersSchema.parse({
          "harga-min": "500000000",
          "harga-max": "1000000000",
        }),
      }).where.priceIdr,
    ).toEqual({ gte: 500000000, lte: 1000000000 });
  });

  it("maps minimum rooms, areas and certificate", () => {
    const { where } = buildListingQuery({
      purpose: "JUAL",
      filters: browseFiltersSchema.parse({
        kamar: "3",
        km: "2",
        "lt-min": "100",
        "lb-min": "80",
        sertifikat: "HGB",
      }),
    });
    expect(where.bedrooms).toEqual({ gte: 3 });
    expect(where.bathrooms).toEqual({ gte: 2 });
    expect(where.landAreaM2).toEqual({ gte: 100 });
    expect(where.buildingAreaM2).toEqual({ gte: 80 });
    expect(where.certificate).toBe("HGB");
  });

  it("maps a q keyword to a case-insensitive title match", () => {
    const { where } = buildListingQuery({
      q: "kemang",
      filters: defaultFilters,
    });
    expect(where.title).toEqual({ contains: "kemang", mode: "insensitive" });
  });

  it("ANDs all filters onto one where object", () => {
    const { where } = buildListingQuery({
      purpose: "JUAL",
      propertyType: "RUMAH",
      cityId: "3171",
      filters: browseFiltersSchema.parse({
        kecamatan: "kebayoran-baru",
        "harga-min": "500000000",
        "harga-max": "2000000000",
        kamar: "3",
        sertifikat: "SHM",
      }),
    });
    expect(where).toEqual({
      status: "PUBLISHED",
      purpose: "JUAL",
      propertyType: "RUMAH",
      cityId: "3171",
      district: { is: { slug: "kebayoran-baru" } },
      priceIdr: { gte: 500000000, lte: 2000000000 },
      bedrooms: { gte: 3 },
      certificate: "SHM",
    });
  });

  it("maps sort options", () => {
    const sortOf = (urutkan: string) =>
      buildListingQuery({
        purpose: "JUAL",
        filters: browseFiltersSchema.parse({ urutkan }),
      }).orderBy;
    expect(sortOf("terbaru")).toEqual([{ publishedAt: "desc" }]);
    expect(sortOf("harga-terendah")).toEqual([
      { priceIdr: "asc" },
      { publishedAt: "desc" },
    ]);
    expect(sortOf("harga-tertinggi")).toEqual([
      { priceIdr: "desc" },
      { publishedAt: "desc" },
    ]);
  });

  it("computes pagination from halaman", () => {
    const { skip, take } = buildListingQuery({
      purpose: "JUAL",
      filters: browseFiltersSchema.parse({ halaman: "3" }),
    });
    expect(skip).toBe(48);
    expect(take).toBe(24);
  });
});
