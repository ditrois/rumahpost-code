import ExcelJS from "exceljs";
import JSZip from "jszip";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({
  cloudinary: { uploader: { upload: vi.fn() } },
}));

import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { createTracker, uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";
import { importRumah123For } from "@/lib/import-rumah123/run-import";

// End-to-end coverage against the real (local) Postgres: both sheets parsed
// by column name, the location line parsed/normalised/resolved against
// wilayah rows this suite creates itself, purpose/property-type mapping, cover photo
// selection, an unresolvable-location row rejected with a reason, a
// photo-less row demoted to DRAFT, and the publish-quota boundary. Cloudinary
// is mocked — no network call is made for photos.

const RUMAH_HEADER = [
  "no",
  "tipe properti",
  "kategori",
  "jenis properti",
  "id area",
  "luas tanah",
  "luas bangunan",
  "harga",
  "periode sewa",
  "judul iklan",
  "deskripsi iklan",
  "gambar cover utama",
  "kamar tidur",
  "kamar mandi",
  "jumlah lantai",
];

const TANAH_HEADER = [
  "no",
  "tipe properti",
  "kategori",
  "jenis properti",
  "id area",
  "luas tanah",
  "satuan tanah",
  "harga",
  "satuan harga",
  "periode sewa",
  "judul iklan",
  "deskripsi iklan",
  "gambar cover utama",
];

const TINY_PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

interface FixtureOptions {
  rumahRows?: (string | number)[][];
  tanahRows?: (string | number)[][];
  photos?: Record<string, Buffer>;
}

async function buildFixtureZip({
  rumahRows = [],
  tanahRows = [],
  photos = {},
}: FixtureOptions): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const rumah = workbook.addWorksheet("rumah");
  rumah.addRow(RUMAH_HEADER);
  for (const row of rumahRows) rumah.addRow(row);

  const tanah = workbook.addWorksheet("tanah");
  tanah.addRow(TANAH_HEADER);
  for (const row of tanahRows) tanah.addRow(row);

  const xlsxBuffer = Buffer.from(await workbook.xlsx.writeBuffer());

  const zip = new JSZip();
  zip.file("mass_upload_template.xlsx", xlsxBuffer);
  for (const [path, buffer] of Object.entries(photos)) zip.file(path, buffer);

  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

/**
 * A description shaped the way the exporter actually writes one: sections
 * joined by a BLANK line, title first. The blank separator matters — a
 * parser reading a fixed line index lands on it instead of the location.
 */
function locationLine(marker: string, location: string): string {
  return `Judul.\n\n${marker} di ${location}.\n\n- Harga: Rp 500.000.000`;
}

const UNKNOWN_LOCATION = "Antah Berantah, Kab. Tidak Pernah Ada, Planet Asing";

/**
 * Two places under one province, shaped like the real Bali rows the importer
 * was built against but with a per-run-unique suffix on every name.
 *
 * These are created per test rather than assumed to be in the database. The
 * importer resolves a location by matching description prose against the
 * wilayah tables, and CI applies migrations without seeding wilayah data — a
 * suite that leans on a developer's seeded database passes locally and fails
 * in CI, which is exactly what happened. The suffix additionally keeps these
 * rows from colliding with real seeded data locally, where a second province
 * named "Bali" would make resolution ambiguous.
 */
async function createPlaces() {
  const suffix = uniqueSuffix();
  const province = `Bali ${suffix}`;

  const gianyar = await tracker.createNamedWilayah({
    province,
    city: `Kabupaten Gianyar ${suffix}`,
    district: `Blahbatuh ${suffix}`,
    village: `Saba ${suffix}`,
  });
  await tracker.createNamedWilayah({
    under: gianyar.province,
    city: `Kota Denpasar ${suffix}`,
    district: `Denpasar Selatan ${suffix}`,
  });

  return {
    province,
    expected: {
      city: `Kabupaten Gianyar ${suffix}`,
      district: `Blahbatuh ${suffix}`,
      village: `Saba ${suffix}`,
    },
    // What the ZIP writes: "Kab." abbreviated, as rumah123 exports it.
    gianyarLine: `Saba ${suffix}, Kec. Blahbatuh ${suffix}, Kab. Gianyar ${suffix}, ${province}`,
    // What the importer should store, with "Kab." expanded to "Kabupaten".
    gianyarAddress: `Saba ${suffix}, Kec. Blahbatuh ${suffix}, Kabupaten Gianyar ${suffix}, ${province}`,
    denpasarLine: `Kec. Denpasar Selatan ${suffix}, Kota Denpasar ${suffix}, ${province}`,
    // The shape ditrois/property#891 actually exported: "Kabupaten" spelled
    // out and no "Kec." prefix on the district. Same rows as gianyarLine, so
    // it must resolve to the same four ids.
    noPrefixLine: `Saba ${suffix}, Blahbatuh ${suffix}, Kabupaten Gianyar ${suffix}, ${province}`,
  };
}

const mockedUpload = vi.mocked(cloudinary.uploader.upload);
const tracker = createTracker();

afterEach(async () => {
  vi.clearAllMocks();
  await tracker.cleanup();
});

function stubUploads() {
  let counter = 0;
  mockedUpload.mockImplementation(async () => {
    counter += 1;
    return {
      public_id: `listings/test/photo-${counter}`,
      secure_url: `https://res.cloudinary.com/demo/image/upload/v1/photo-${counter}.jpg`,
      width: 800,
      height: 600,
    } as Awaited<ReturnType<typeof cloudinary.uploader.upload>>;
  });
}

describe("importRumah123For", () => {
  it("rejects the whole import up front when the agent has no active subscription", async () => {
    const agent = await tracker.createUser("AGENT");
    const zip = await buildFixtureZip({});

    const result = await importRumah123For(agent.id, zip);

    expect(result).toEqual({ ok: false, error: expect.any(String) });
    expect(mockedUpload).not.toHaveBeenCalled();
  });

  it(
    "parses both sheets by column name, maps purpose/propertyType, resolves the " +
      "location hierarchically, selects the cover photo, and rejects an " +
      "unresolvable-location row with a reason",
    async () => {
      stubUploads();
      const agent = await tracker.createUser("AGENT");
      await tracker.createActiveSubscription(agent.id, { maxActiveListings: 10 });
      const places = await createPlaces();

      const zip = await buildFixtureZip({
        rumahRows: [
          [
            1,
            "Residensial",
            "Dijual",
            "Rumah",
            12345,
            150,
            120,
            800_000_000,
            "",
            "Rumah Saba Gianyar Siap Huni",
            locationLine("Dijual Rumah", places.gianyarLine),
            "cover.jpg",
            3,
            2,
            1,
          ],
        ],
        tanahRows: [
          [
            1,
            "Tanah",
            "Disewa",
            "Tanah",
            54321,
            "500.00",
            "m2",
            // Written the way the exporter actually emits a DECIMAL column —
            // a string with a decimal dot, not a number.
            "20000000.00",
            "per tahun",
            "Tahunan",
            "Tanah Sewa Denpasar",
            locationLine("Disewakan Tanah", places.denpasarLine),
            "",
          ],
          [
            2,
            "Tanah",
            "Dijual",
            "Tanah",
            99999,
            300,
            "m2",
            100_000_000,
            "",
            "",
            "Tanah Lokasi Tidak Dikenal",
            locationLine("Dijual Tanah", UNKNOWN_LOCATION),
            "",
          ],
        ],
        photos: {
          "rumah/1/a.jpg": TINY_PHOTO,
          "rumah/1/cover.jpg": TINY_PHOTO,
          "tanah/1/tanah.jpg": TINY_PHOTO,
        },
      });

      const result = await importRumah123For(agent.id, zip);
      if (!result.ok) throw new Error(`expected ok:true, got ${result.error}`);

      expect(result.report.summary).toEqual({
        totalRows: 3,
        published: 2,
        draft: 0,
        failed: 1,
      });

      const rumahRow = result.report.rows.find((r) => r.sheet === "rumah" && r.no === "1")!;
      expect(rumahRow.outcome).toBe("published");
      const tanahRow1 = result.report.rows.find((r) => r.sheet === "tanah" && r.no === "1")!;
      expect(tanahRow1.outcome).toBe("published");
      const tanahRow2 = result.report.rows.find((r) => r.sheet === "tanah" && r.no === "2")!;
      expect(tanahRow2.outcome).toBe("failed");
      expect(tanahRow2.reason).toEqual(expect.any(String));

      // Location resolved hierarchically, scoped at every level.
      const listing = await db.listing.findUniqueOrThrow({
        where: { id: rumahRow.listingId! },
        include: { province: true, city: true, district: true, village: true, photos: true },
      });
      expect(listing.province.name).toBe(places.province);
      expect(listing.city.name).toBe(places.expected.city);
      expect(listing.district?.name).toBe(places.expected.district);
      expect(listing.village?.name).toBe(places.expected.village);
      expect(listing.address).toBe(places.gianyarAddress);
      expect(listing.status).toBe("PUBLISHED");
      expect(listing.certificate).toBeNull();
      expect(listing.latitude).toBeNull();

      // Cover photo selection: "cover.jpg" (matching "gambar cover utama")
      // is the one flagged as the cover, at sortOrder 0.
      expect(listing.photos).toHaveLength(2);
      const cover = listing.photos.find((p) => p.isCover);
      expect(cover?.sortOrder).toBe(0);

      // purpose/propertyType mapping for the SEWA "tanah" row.
      const tanahListing = await db.listing.findUniqueOrThrow({
        where: { id: tanahRow1.listingId! },
      });
      // Decimal-dot cells survive the exceljs -> mapper -> database chain
    // without the 100x inflation that shipped.
    expect(tanahListing.priceIdr).toBe(BigInt(20_000_000));
    expect(tanahListing.landAreaM2).toBe(500);
    expect(tanahListing.propertyType).toBe("TANAH");
      expect(tanahListing.purpose).toBe("SEWA");
      expect(tanahListing.rentPeriod).toBe("PER_TAHUN");

      // The unresolvable row created nothing.
      expect(
        await db.listing.count({ where: { agentId: agent.id, title: "Tanah Lokasi Tidak Dikenal" } }),
      ).toBe(0);
    },
  );

  it("publishes rows while under quota, then falls back to DRAFT without ever exceeding it", async () => {
    stubUploads();
    const agent = await tracker.createUser("AGENT");
    await tracker.createActiveSubscription(agent.id, { maxActiveListings: 1 });
    const places = await createPlaces();

    const zip = await buildFixtureZip({
      rumahRows: [
        [
          1,
          "Residensial",
          "Dijual",
          "Rumah",
          1,
          150,
          120,
          800_000_000,
          "",
          "Rumah Pertama Gianyar",
          locationLine("Dijual Rumah", places.gianyarLine),
          "",
          3,
          2,
          1,
        ],
        [
          2,
          "Residensial",
          "Dijual",
          "Rumah",
          2,
          150,
          120,
          900_000_000,
          "",
          "Rumah Kedua Denpasar",
          locationLine("Dijual Rumah", places.denpasarLine),
          "",
          3,
          2,
          1,
        ],
      ],
      photos: {
        "rumah/1/a.jpg": TINY_PHOTO,
        "rumah/2/a.jpg": TINY_PHOTO,
      },
    });

    const result = await importRumah123For(agent.id, zip);
    if (!result.ok) throw new Error(`expected ok:true, got ${result.error}`);

    expect(result.report.summary).toEqual({
      totalRows: 2,
      published: 1,
      draft: 1,
      failed: 0,
    });

    const row1 = result.report.rows.find((r) => r.no === "1")!;
    const row2 = result.report.rows.find((r) => r.no === "2")!;
    expect(row1.outcome).toBe("published");
    expect(row2.outcome).toBe("draft");
    expect(row2.reason).toEqual(expect.stringContaining("Kuota"));

    // Never exceeds the plan's maxActiveListings, however many rows import.
    expect(await db.listing.count({ where: { agentId: agent.id, status: "PUBLISHED" } })).toBe(1);
  });

  it("resolves a real-export location chain that carries no Kec./Kab. prefixes", async () => {
    stubUploads();
    const agent = await tracker.createUser("AGENT");
    await tracker.createActiveSubscription(agent.id, { maxActiveListings: 10 });
    const places = await createPlaces();

    const zip = await buildFixtureZip({
      tanahRows: [
        [
          1,
          "Tanah",
          "Dijual",
          "Tanah",
          99999,
          100,
          "m2",
          500_000_000,
          "",
          "",
          "Tanah 1 Are di Selatan Pasar Sukawati",
          // A full real-shaped description: title, location, spec block,
          // then the "Keunggulan:" block — the detail fields have no column
          // in the template and exist only here.
          [
            `Tanah 1 Are di Selatan Pasar Sukawati`,
            ``,
            `Dijual Tanah Milik Pribadi di ${places.noPrefixLine}`,
            ``,
            `- Harga: Rp 400.000.000 (Rp 400.000.000 per are)`,
            `- Luas Tanah: 100.00 m²`,
            `- Akses Jalan: Motor`,
            `- Posisi Hook`,
            `- Zona: Kuning`,
            `- Sertifikat: SHM`,
            ``,
            `Keunggulan:`,
            `- 3 menit ke pasar sukawati`,
            `- 14 menit ke bypass Ida Bagus Mantra`,
          ].join("\n"),
          "",
        ],
      ],
      photos: { "tanah/1/a.jpg": TINY_PHOTO },
    });

    const result = await importRumah123For(agent.id, zip);
    if (!result.ok) throw new Error(`expected ok:true, got ${result.error}`);

    const row = result.report.rows[0]!;
    expect(row.outcome).toBe("published");

    // Resolved all four levels despite the missing prefixes, and despite the
    // title itself containing " di " ahead of the real location line.
    const listing = await db.listing.findUniqueOrThrow({
      where: { id: row.listingId! },
      include: { province: true, city: true, district: true, village: true },
    });
    expect(listing.province.name).toBe(places.province);
    expect(listing.city.name).toBe(places.expected.city);
    expect(listing.district?.name).toBe(places.expected.district);
    expect(listing.village?.name).toBe(places.expected.village);

    // Detail fields recovered from the description prose, since the
    // mass-upload template has no columns for them. `certificate` is the
    // clearest case: the sheet's `sertifikat` column is blank by design.
    expect(listing).toMatchObject({
      certificate: "SHM",
      priceUnit: "PER_ARE",
      roadAccess: "MOTOR",
      isCorner: true,
      landZone: "KUNING",
      sellingPoints: ["3 menit ke pasar sukawati", "14 menit ke bypass Ida Bagus Mantra"],
    });
  });

  it("imports a photo-less row as DRAFT rather than publishing without a photo", async () => {
    stubUploads();
    const agent = await tracker.createUser("AGENT");
    await tracker.createActiveSubscription(agent.id, { maxActiveListings: 10 });
    const places = await createPlaces();

    const zip = await buildFixtureZip({
      rumahRows: [
        [
          1,
          "Residensial",
          "Dijual",
          "Rumah",
          1,
          150,
          120,
          800_000_000,
          "",
          "Rumah Tanpa Foto",
          locationLine("Dijual Rumah", places.gianyarLine),
          "",
          3,
          2,
          1,
        ],
      ],
      photos: {},
    });

    const result = await importRumah123For(agent.id, zip);
    if (!result.ok) throw new Error(`expected ok:true, got ${result.error}`);

    expect(result.report.rows[0]).toMatchObject({
      outcome: "draft",
      reason: expect.stringContaining("foto"),
    });
    expect(mockedUpload).not.toHaveBeenCalled();
  });
});
