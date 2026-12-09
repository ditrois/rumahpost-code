import { describe, it, expect } from "vitest";

import {
  listingPhotoSchema,
  listingSchema,
  type ListingFormInput,
} from "@/lib/validators/listing";

const validPhoto = {
  cloudinaryPublicId: "listings/agent-1/foto-1",
  secureUrl: "https://res.cloudinary.com/test/image/upload/foto-1.jpg",
  width: 1200,
  height: 900,
};

const baseInput: ListingFormInput = {
  title: "Rumah Mewah Modern di Jakarta Selatan",
  description:
    "Rumah dua lantai dengan taman luas, dekat sekolah internasional dan tol.",
  purpose: "JUAL",
  rentPeriod: "",
  propertyType: "RUMAH",
  priceIdr: "1500000000",
  bedrooms: "3",
  bathrooms: "2",
  floors: "2",
  landAreaM2: "200",
  buildingAreaM2: "150",
  certificate: "SHM",
  provinceId: "31",
  cityId: "3171",
  districtId: "",
  address: "Jl. Kemang Raya No. 12, Jakarta Selatan",
  latitude: "",
  longitude: "",
  photos: [validPhoto],
};

function messagesFor(input: ListingFormInput, path: string): string[] {
  const result = listingSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues
    .filter((issue) => issue.path.join(".") === path)
    .map((issue) => issue.message);
}

describe("listingSchema", () => {
  it("parses a full valid JUAL listing and coerces numeric fields", () => {
    const result = listingSchema.safeParse(baseInput);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toMatchObject({
      purpose: "JUAL",
      rentPeriod: null,
      priceIdr: 1_500_000_000,
      bedrooms: 3,
      bathrooms: 2,
      floors: 2,
      landAreaM2: 200,
      buildingAreaM2: 150,
      districtId: null,
      latitude: undefined,
      longitude: undefined,
    });
  });

  describe("rentPeriod refine", () => {
    it("requires rentPeriod when purpose is SEWA", () => {
      const messages = messagesFor(
        { ...baseInput, purpose: "SEWA", rentPeriod: "" },
        "rentPeriod",
      );
      expect(messages).toContain("Periode sewa wajib dipilih untuk iklan sewa");
    });

    it("accepts SEWA with a rentPeriod", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        purpose: "SEWA",
        rentPeriod: "PER_BULAN",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.rentPeriod).toBe("PER_BULAN");
    });

    it("rejects rentPeriod when purpose is JUAL", () => {
      const messages = messagesFor(
        { ...baseInput, purpose: "JUAL", rentPeriod: "PER_TAHUN" },
        "rentPeriod",
      );
      expect(messages).toContain("Periode sewa hanya untuk iklan sewa");
    });
  });

  describe("priceIdr coercion and bounds", () => {
    it("coerces a plain digit string", () => {
      const result = listingSchema.safeParse(baseInput);
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.priceIdr).toBe(1_500_000_000);
    });

    it("accepts id-ID thousand separators", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        priceIdr: "1.500.000.000",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.priceIdr).toBe(1_500_000_000);
    });

    it("accepts the maximum of 1e15", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        priceIdr: "1000000000000000",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.priceIdr).toBe(1e15);
    });

    it("rejects values above 1e15", () => {
      expect(
        messagesFor({ ...baseInput, priceIdr: "1000000000000001" }, "priceIdr"),
      ).not.toHaveLength(0);
    });

    it.each([
      ["empty", ""],
      ["zero", "0"],
      ["negative", "-5000"],
      ["non-numeric", "satu miliar"],
      ["decimal", "1500000000.50"],
    ])("rejects %s input", (_label, priceIdr) => {
      expect(messagesFor({ ...baseInput, priceIdr }, "priceIdr")).not.toHaveLength(
        0,
      );
    });
  });

  describe("optional numeric fields", () => {
    it("treats empty strings as undefined", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        bedrooms: "",
        bathrooms: "",
        floors: "",
        landAreaM2: "",
        buildingAreaM2: "",
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.data.bedrooms).toBeUndefined();
      expect(result.data.landAreaM2).toBeUndefined();
    });

    it("rejects bedrooms above 50", () => {
      expect(
        messagesFor({ ...baseInput, bedrooms: "51" }, "bedrooms"),
      ).not.toHaveLength(0);
    });

    it("rejects landAreaM2 of 0", () => {
      expect(
        messagesFor({ ...baseInput, landAreaM2: "0" }, "landAreaM2"),
      ).not.toHaveLength(0);
    });

    it("rejects landAreaM2 above 1,000,000", () => {
      expect(
        messagesFor({ ...baseInput, landAreaM2: "1000001" }, "landAreaM2"),
      ).not.toHaveLength(0);
    });

    it("rejects non-integer bedrooms", () => {
      expect(
        messagesFor({ ...baseInput, bedrooms: "2.5" }, "bedrooms"),
      ).not.toHaveLength(0);
    });
  });

  describe("property detail fields", () => {
    it("parses the additional property specifications", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        facingDirections: ["UTARA", "TIMUR"],
        roadWidthM: "4,5",
        roadAccess: "MOBIL",
        isCorner: "YA",
        frontageWidthM: "10.5",
        landLengthM: "20",
        electricityVa: "2200",
        waterSource: "PDAM",
        carportCapacity: "2",
        sellingPoints: ["Dekat sekolah", "  Akses tol  "],
        additionalBenefits: ["Gratis AC"],
        videoUrl: "https://res.cloudinary.com/demo/video/upload/rumah.mp4",
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.data).toMatchObject({
        facingDirections: ["UTARA", "TIMUR"],
        roadWidthM: 4.5,
        roadAccess: "MOBIL",
        isCorner: true,
        frontageWidthM: 10.5,
        landLengthM: 20,
        electricityVa: 2200,
        waterSource: "PDAM",
        carportCapacity: 2,
        sellingPoints: ["Dekat sekolah", "Akses tol"],
        additionalBenefits: ["Gratis AC"],
      });
    });

    it("allows per-are price and zoning for land", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        propertyType: "TANAH",
        priceUnit: "PER_ARE",
        landZone: "KUNING",
      });
      expect(result.success).toBe(true);
    });

    it("rejects per-are price and zoning for non-land listings", () => {
      expect(
        messagesFor({ ...baseInput, priceUnit: "PER_ARE" }, "priceUnit"),
      ).toContain("Harga per are hanya tersedia untuk tanah");
      expect(
        messagesFor({ ...baseInput, landZone: "HIJAU" }, "landZone"),
      ).toContain("Zona tanah hanya tersedia untuk properti tanah");
    });
  });

  describe("latitude/longitude pairing", () => {
    it("accepts both provided", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        latitude: "-6.2607",
        longitude: "106.8138",
      });
      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.data.latitude).toBeCloseTo(-6.2607);
      expect(result.data.longitude).toBeCloseTo(106.8138);
    });

    it("accepts neither provided", () => {
      expect(listingSchema.safeParse(baseInput).success).toBe(true);
    });

    it("rejects latitude without longitude", () => {
      expect(
        messagesFor(
          { ...baseInput, latitude: "-6.2607", longitude: "" },
          "longitude",
        ),
      ).toContain("Latitude dan longitude harus diisi bersamaan");
    });

    it("rejects longitude without latitude", () => {
      expect(
        messagesFor(
          { ...baseInput, latitude: "", longitude: "106.8138" },
          "latitude",
        ),
      ).toContain("Latitude dan longitude harus diisi bersamaan");
    });

    it("rejects non-numeric coordinates", () => {
      expect(
        messagesFor(
          { ...baseInput, latitude: "abc", longitude: "106.8" },
          "latitude",
        ),
      ).not.toHaveLength(0);
    });

    it.each([
      ["latitude", "-90.1", "106.8"],
      ["latitude", "90.1", "106.8"],
      ["longitude", "-180.1", "-6.2"],
      ["longitude", "180.1", "-6.2"],
    ])("rejects out-of-range %s", (field, value, other) => {
      const input =
        field === "latitude"
          ? { ...baseInput, latitude: value, longitude: other }
          : { ...baseInput, latitude: other, longitude: value };
      expect(messagesFor(input, field)).not.toHaveLength(0);
    });
  });

  describe("photos", () => {
    it("accepts an empty array (draft)", () => {
      expect(
        listingSchema.safeParse({ ...baseInput, photos: [] }).success,
      ).toBe(true);
    });

    it("accepts 20 photos", () => {
      const photos = Array.from({ length: 20 }, (_, i) => ({
        ...validPhoto,
        cloudinaryPublicId: `listings/agent-1/foto-${i}`,
      }));
      expect(listingSchema.safeParse({ ...baseInput, photos }).success).toBe(
        true,
      );
    });

    it("rejects 21 photos", () => {
      const photos = Array.from({ length: 21 }, (_, i) => ({
        ...validPhoto,
        cloudinaryPublicId: `listings/agent-1/foto-${i}`,
      }));
      expect(messagesFor({ ...baseInput, photos }, "photos")).toContain(
        "Maksimal 20 foto",
      );
    });

    it("rejects a photo without a publicId", () => {
      const photos = [{ ...validPhoto, cloudinaryPublicId: "" }];
      expect(listingSchema.safeParse({ ...baseInput, photos }).success).toBe(
        false,
      );
    });

    it("rejects a photo URL from an untrusted host", () => {
      const photos = [
        { ...validPhoto, secureUrl: "https://example.com/photo.jpg" },
      ];
      expect(listingSchema.safeParse({ ...baseInput, photos }).success).toBe(
        false,
      );
    });
  });

  describe("text and location fields", () => {
    it("rejects a title shorter than 10 chars", () => {
      expect(
        messagesFor({ ...baseInput, title: "Rumah" }, "title"),
      ).toContain("Judul minimal 10 karakter");
    });

    it("rejects a description shorter than 30 chars", () => {
      expect(
        messagesFor({ ...baseInput, description: "Bagus." }, "description"),
      ).not.toHaveLength(0);
    });

    it("rejects an empty provinceId and cityId", () => {
      expect(
        messagesFor({ ...baseInput, provinceId: "" }, "provinceId"),
      ).not.toHaveLength(0);
      expect(
        messagesFor({ ...baseInput, cityId: "" }, "cityId"),
      ).not.toHaveLength(0);
    });

    it("keeps a provided districtId", () => {
      const result = listingSchema.safeParse({
        ...baseInput,
        districtId: "3171010",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.districtId).toBe("3171010");
    });

    it("rejects an address shorter than 10 chars", () => {
      expect(
        messagesFor({ ...baseInput, address: "Jl. A" }, "address"),
      ).not.toHaveLength(0);
    });
  });
});

describe("listingPhotoSchema secureUrl", () => {
  it("returns a failure for a malformed URL instead of throwing", () => {
    // Zod runs refinements even after .url() has already failed, so an
    // unguarded new URL() inside the refine made safeParse THROW — turning a
    // bad photo URL into a 500 rather than a validation error.
    const result = listingPhotoSchema.safeParse({
      cloudinaryPublicId: "listings/agent-1/foto-1",
      secureUrl: "not a url at all",
      width: 800,
      height: 600,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a well-formed URL from another host", () => {
    const result = listingPhotoSchema.safeParse({
      cloudinaryPublicId: "listings/agent-1/foto-1",
      secureUrl: "https://evil.example.com/foto-1.jpg",
      width: 800,
      height: 600,
    });
    expect(result.success).toBe(false);
  });
});
