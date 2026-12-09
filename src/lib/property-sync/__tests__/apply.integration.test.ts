import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cloudinary", () => ({
  cloudinary: { uploader: { upload: vi.fn() } },
}));
vi.mock("@/lib/social/download-image", () => ({
  downloadToBuffer: vi.fn(async () => Buffer.from([0xff, 0xd8, 0xff, 0xd9])),
}));

import { cloudinary } from "@/lib/cloudinary";
import { db } from "@/lib/db";
import { createTracker, uniqueSuffix } from "@/lib/__tests__/helpers/db-fixtures";
import { applySync, reconcileAgentListings } from "@/lib/property-sync/apply";
import { SOURCE_SYSTEM } from "@/lib/property-sync/connection";
import type { SyncProperty } from "@/lib/property-sync/payload";
import { downloadToBuffer } from "@/lib/social/download-image";

const mockedUpload = vi.mocked(cloudinary.uploader.upload);
const mockedDownload = vi.mocked(downloadToBuffer);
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
      public_id: `listing-sync/photo-${counter}`,
      secure_url: `https://res.cloudinary.test/sync-${counter}.jpg`,
      width: 1200,
      height: 800,
    } as Awaited<ReturnType<typeof cloudinary.uploader.upload>>;
  });
}

/** An agent with an active plan and a real wilayah to resolve against. */
async function fixture(maxActiveListings: number) {
  const agent = await tracker.createUser("AGENT");
  await tracker.createActiveSubscription(agent.id, { maxActiveListings });
  const suffix = uniqueSuffix();
  const place = await tracker.createNamedWilayah({
    province: `Bali ${suffix}`,
    city: `Kabupaten Gianyar ${suffix}`,
    district: `Sukawati ${suffix}`,
    village: `Sukawati ${suffix}`,
  });
  return { agent, suffix, place };
}

function property(
  id: string,
  suffix: string,
  overrides: Partial<SyncProperty> = {},
): SyncProperty {
  return {
    sourcePropertyId: id,
    status: "Published",
    priority: null,
    verifiedAt: null,
    updatedAt: null,
    title: `Properti ${id}`,
    description: "Deskripsi properti.",
    purpose: "JUAL",
    propertyType: "TANAH",
    priceIdr: 400_000_000,
    priceUnit: "GLOBAL",
    location: {
      province: `Bali ${suffix}`,
      city: `Kabupaten Gianyar ${suffix}`,
      district: `Sukawati ${suffix}`,
      village: `Sukawati ${suffix}`,
    },
    latitude: null,
    longitude: null,
    specs: {
      landAreaM2: 100,
      buildingAreaM2: null,
      bedrooms: null,
      bathrooms: null,
      floors: null,
      carportCapacity: null,
      electricityVa: null,
      waterSource: null,
      facingDirections: [],
      roadWidthM: null,
      roadAccess: "MOTOR",
      frontageWidthM: null,
      landLengthM: null,
      isCorner: true,
      landZone: "KUNING",
      certificate: "SHM",
    },
    sellingPoints: ["Dekat pasar"],
    additionalBenefits: [],
    photos: [{ url: `https://src.test/${id}-1.jpg`, sortOrder: 0, isCover: true }],
    videoUrl: null,
    ...overrides,
  };
}

async function listings(agentId: string) {
  return db.listing.findMany({
    where: { agentId, sourceSystem: SOURCE_SYSTEM },
    orderBy: { sourcePropertyId: "asc" },
    select: {
      sourcePropertyId: true,
      status: true,
      title: true,
      priceIdr: true,
      certificate: true,
      landZone: true,
      sellingPoints: true,
      photos: { select: { sourceUrl: true, isCover: true } },
    },
  });
}

describe("applySync", () => {
  it("creates listings, resolves location, and publishes within quota", async () => {
    stubUploads();
    const { agent, suffix, place } = await fixture(10);

    const result = await applySync(agent.id, {
      mode: "full",
      properties: [property("101", suffix), property("102", suffix)],
    });

    expect(result.synced).toBe(2);
    expect(result.selected).toBe(2);
    expect(result.rejected).toEqual([]);

    const rows = await listings(agent.id);
    expect(rows.map((r) => r.status)).toEqual(["PUBLISHED", "PUBLISHED"]);
    expect(rows[0]!.certificate).toBe("SHM");
    expect(rows[0]!.landZone).toBe("KUNING");
    expect(rows[0]!.sellingPoints).toEqual(["Dekat pasar"]);

    const created = await db.listing.findFirstOrThrow({
      where: { agentId: agent.id, sourcePropertyId: "101" },
      select: { provinceId: true, cityId: true, districtId: true, villageId: true },
    });
    expect(created.provinceId).toBe(place.province.id);
    expect(created.villageId).toBe(place.village!.id);
  });

  it("is idempotent: re-syncing does not duplicate or re-upload", async () => {
    // The daily full sync of untouched properties must cost no bandwidth.
    stubUploads();
    const { agent, suffix } = await fixture(10);
    const payload = { mode: "full" as const, properties: [property("101", suffix)] };

    await applySync(agent.id, payload);
    expect(mockedDownload).toHaveBeenCalledTimes(1);

    await applySync(agent.id, payload);

    expect(await listings(agent.id)).toHaveLength(1);
    // Unchanged photo URL means no second fetch or upload.
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(mockedUpload).toHaveBeenCalledTimes(1);
  });

  it("re-uploads only the photo whose source URL changed", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(10);
    await applySync(agent.id, {
      mode: "full",
      properties: [property("101", suffix)],
    });

    await applySync(agent.id, {
      mode: "full",
      properties: [
        property("101", suffix, {
          photos: [
            { url: "https://src.test/101-REPLACED.jpg", sortOrder: 0, isCover: true },
          ],
        }),
      ],
    });

    expect(mockedDownload).toHaveBeenCalledTimes(2);
    const rows = await listings(agent.id);
    expect(rows[0]!.photos).toHaveLength(1);
    expect(rows[0]!.photos[0]!.sourceUrl).toBe("https://src.test/101-REPLACED.jpg");
  });

  it("overwrites property-owned content on the next sync", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(10);
    await applySync(agent.id, {
      mode: "full",
      properties: [property("101", suffix)],
    });

    await applySync(agent.id, {
      mode: "full",
      properties: [
        property("101", suffix, { title: "Judul Baru", priceIdr: 555_000_000 }),
      ],
    });

    const rows = await listings(agent.id);
    expect(rows[0]!.title).toBe("Judul Baru");
    expect(rows[0]!.priceIdr).toBe(BigInt(555_000_000));
  });

  it("never touches RumahPost-owned settings", async () => {
    // The rule that makes sync safe to run daily: it cannot undo what the
    // agent configured here.
    stubUploads();
    const { agent, suffix } = await fixture(10);
    await applySync(agent.id, {
      mode: "full",
      properties: [property("101", suffix)],
    });
    await db.agentPostingConfig.create({
      data: { agentId: agent.id, isActive: true, watermarkText: "Devi Property" },
    });

    await applySync(agent.id, {
      mode: "full",
      properties: [property("101", suffix, { title: "Judul Baru" })],
    });

    const config = await db.agentPostingConfig.findUniqueOrThrow({
      where: { agentId: agent.id },
    });
    expect(config.isActive).toBe(true);
    expect(config.watermarkText).toBe("Devi Property");
  });

  it("archives the lowest-ranked when the quota is smaller than the set", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(1);

    const result = await applySync(agent.id, {
      mode: "full",
      properties: [
        property("low", suffix, { priority: "Low Priority" }),
        property("high", suffix, { priority: "High Priority" }),
      ],
    });

    expect(result.selected).toBe(1);
    expect(result.archived).toBe(1);
    const rows = await listings(agent.id);
    const byId = new Map(rows.map((r) => [r.sourcePropertyId, r.status]));
    expect(byId.get("high")).toBe("PUBLISHED");
    expect(byId.get("low")).toBe("ARCHIVED");
  });

  it("archives a property that turns Sold and promotes the next best", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(1);
    await applySync(agent.id, {
      mode: "full",
      properties: [
        property("a", suffix, { priority: "High Priority" }),
        property("b", suffix),
      ],
    });

    await applySync(agent.id, {
      mode: "full",
      properties: [
        property("a", suffix, { priority: "High Priority", status: "Sold" }),
        property("b", suffix),
      ],
    });

    const byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("a")).toBe("ARCHIVED");
    expect(byId.get("b")).toBe("PUBLISHED");
  });

  it("archives what a FULL sync omits, but a PARTIAL sync leaves it alone", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(10);
    await applySync(agent.id, {
      mode: "full",
      properties: [property("a", suffix), property("b", suffix)],
    });

    // Partial: b is absent but must survive.
    await applySync(agent.id, {
      mode: "partial",
      properties: [property("a", suffix)],
    });
    let byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("b")).toBe("PUBLISHED");

    // Full: b is absent, so it is archived.
    await applySync(agent.id, {
      mode: "full",
      properties: [property("a", suffix)],
    });
    byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("b")).toBe("ARCHIVED");
  });

  it("does not demote a high-priority listing missing from a PARTIAL sync", async () => {
    // A partial sync says nothing about the properties it omits. Ranking
    // them as if they had no priority lets an unrelated update displace a
    // listing the agent deliberately promoted.
    stubUploads();
    const { agent, suffix } = await fixture(1);
    await applySync(agent.id, {
      mode: "full",
      properties: [
        property("vip", suffix, { priority: "High Priority" }),
        property("plain", suffix),
      ],
    });
    let byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("vip")).toBe("PUBLISHED");

    // Touch only the OTHER property. "vip" is unmentioned, not demoted.
    await applySync(agent.id, {
      mode: "partial",
      properties: [property("plain", suffix, { title: "Judul baru" })],
    });

    byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("vip")).toBe("PUBLISHED");
    expect(byId.get("plain")).toBe("ARCHIVED");
  });

  it("rejects an unresolvable location instead of guessing a regency", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(10);

    const result = await applySync(agent.id, {
      mode: "full",
      properties: [
        property("bad", suffix, {
          location: {
            province: "Planet Asing",
            city: "Kota Antah",
            district: null,
            village: null,
          },
        }),
      ],
    });

    expect(result.rejected).toEqual([
      { sourcePropertyId: "bad", reason: "LOCATION_UNRESOLVED" },
    ]);
    expect(await listings(agent.id)).toHaveLength(0);
  });

  it("rejects a photoless property without failing the batch", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(10);

    const result = await applySync(agent.id, {
      mode: "full",
      properties: [
        property("nophoto", suffix, { photos: [] }),
        property("ok", suffix),
      ],
    });

    expect(result.rejected).toEqual([
      { sourcePropertyId: "nophoto", reason: "NO_PHOTOS" },
    ]);
    expect(result.synced).toBe(1);
    const rows = await listings(agent.id);
    expect(rows.map((r) => r.sourcePropertyId)).toEqual(["ok"]);
  });

  it("archives everything when the plan is gone", async () => {
    stubUploads();
    const agent = await tracker.createUser("AGENT");
    const suffix = uniqueSuffix();
    await tracker.createNamedWilayah({
      province: `Bali ${suffix}`,
      city: `Kabupaten Gianyar ${suffix}`,
      district: `Sukawati ${suffix}`,
      village: `Sukawati ${suffix}`,
    });

    const result = await applySync(agent.id, {
      mode: "full",
      properties: [property("a", suffix)],
    });

    // No active subscription means no allowance at all, rather than a
    // default that would let an unpaid account keep posting.
    expect(result.selected).toBe(0);
    expect(result.plan).toBeNull();
    expect((await listings(agent.id))[0]!.status).toBe("ARCHIVED");
  });

  it("leaves hand-created listings untouched", async () => {
    // Sync owns only what it created; a listing with no sourceSystem must
    // never be archived by someone else's quota.
    stubUploads();
    const { agent, suffix } = await fixture(1);
    const wilayah = await tracker.createWilayah();
    const manual = await tracker.createListing(agent.id, wilayah, "PUBLISHED");

    await applySync(agent.id, {
      mode: "full",
      properties: [property("a", suffix)],
    });

    const untouched = await db.listing.findUniqueOrThrow({
      where: { id: manual.id },
      select: { status: true, sourceSystem: true },
    });
    expect(untouched.status).toBe("PUBLISHED");
    expect(untouched.sourceSystem).toBeNull();
  });
});

describe("reconcileAgentListings", () => {
  it("brings listings down when the plan lapses, with no payload", async () => {
    // The gap this closes: without it, a downgrade or expiry left the agent
    // publishing more than they pay for until property next pushed — up to
    // a day.
    stubUploads();
    const { agent, suffix } = await fixture(10);
    await applySync(agent.id, {
      mode: "full",
      properties: [property("a", suffix), property("b", suffix)],
    });
    expect(
      (await listings(agent.id)).every((r) => r.status === "PUBLISHED"),
    ).toBe(true);

    await db.subscription.updateMany({
      where: { agentId: agent.id },
      data: { status: "EXPIRED" },
    });
    const result = await reconcileAgentListings(agent.id);

    expect(result.selected).toBe(0);
    expect(result.plan).toBeNull();
    expect(
      (await listings(agent.id)).every((r) => r.status === "ARCHIVED"),
    ).toBe(true);
  });

  it("fills the new slots on an upgrade, with no payload", async () => {
    stubUploads();
    const { agent, suffix } = await fixture(1);
    await applySync(agent.id, {
      mode: "full",
      properties: [
        property("a", suffix, { priority: "High Priority" }),
        property("b", suffix),
      ],
    });
    let byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("b")).toBe("ARCHIVED");

    // Upgrade: the archived listing comes back without property pushing.
    const plan = await tracker.createPlan({ maxActiveListings: 10 });
    await db.subscription.updateMany({
      where: { agentId: agent.id },
      data: { planId: plan.id },
    });
    await reconcileAgentListings(agent.id);

    byId = new Map(
      (await listings(agent.id)).map((r) => [r.sourcePropertyId, r.status]),
    );
    expect(byId.get("b")).toBe("PUBLISHED");
  });

  it("ignores listings that did not come from sync", async () => {
    const { agent } = await fixture(0);
    const wilayah = await tracker.createWilayah();
    const manual = await tracker.createListing(agent.id, wilayah, "PUBLISHED");

    await reconcileAgentListings(agent.id);

    const untouched = await db.listing.findUniqueOrThrow({
      where: { id: manual.id },
      select: { status: true },
    });
    expect(untouched.status).toBe("PUBLISHED");
  });
});
