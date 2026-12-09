import type { Session } from "next-auth";
import {
  describe,
  it,
  expect,
  afterEach,
  vi,
  type MockedFunction,
} from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { createListing, publishListing } from "@/actions/listings";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

import {
  createTracker,
  daysFromNow,
} from "@/lib/__tests__/helpers/db-fixtures";

// Task 6 of the posting-scheduler plan removed the automatic autopost trigger
// from the publish path: scheduled slots (src/lib/posting/claim-slots.ts) are
// now the only automatic poster, and the agent-facing MANUAL reshare button
// (src/actions/autopost.ts) is the only other caller of enqueueAutopost. This
// guards against that automatic call ever coming back.

const tracker = createTracker();

const mockedAuth = auth as unknown as MockedFunction<
  () => Promise<Session | null>
>;

afterEach(async () => {
  vi.clearAllMocks();
  await tracker.cleanup();
});

function actAs(user: { id: string; role: "AGENT" | "ADMIN" }) {
  mockedAuth.mockResolvedValue({
    user: { id: user.id, role: user.role, hasProfile: true },
    expires: "",
  });
}

/**
 * Agent with an ACTIVE subscription, a CONNECTED channel, and a DRAFT
 * listing ready to publish.
 *
 * The connected channel is load-bearing for this test, not decoration:
 * enqueueAutopost returns null before creating any job when the agent has no
 * CONNECTED account, so without one the assertion below would pass even if
 * the removed publish-time call were pasted straight back in.
 */
async function createPublishableDraft() {
  const agent = await tracker.createUser("AGENT");
  await tracker.createConnectedChannel(agent.id);
  const plan = await tracker.createPlan();
  await db.subscription.create({
    data: {
      agentId: agent.id,
      planId: plan.id,
      status: "ACTIVE",
      startsAt: new Date(),
      endsAt: daysFromNow(30),
    },
  });
  const wilayah = await tracker.createWilayah();
  const listing = await tracker.createListing(agent.id, wilayah, "DRAFT");
  await db.listingPhoto.create({
    data: {
      listingId: listing.id,
      cloudinaryPublicId: `listings/test-${Date.now()}`,
      secureUrl: `https://res.cloudinary.test/photo-${Date.now()}.jpg`,
      width: 800,
      height: 600,
      sortOrder: 0,
      isCover: true,
    },
  });
  return { agent, listing };
}

describe("publishListing no longer autoposts", () => {
  it("publishing a listing creates no autopost job", async () => {
    const { agent, listing } = await createPublishableDraft();
    actAs(agent);

    const result = await publishListing(listing.id);

    expect(result).toEqual({ ok: true, id: listing.id });
    const published = await db.listing.findUniqueOrThrow({
      where: { id: listing.id },
    });
    expect(published.status).toBe("PUBLISHED");
    expect(
      await db.autopostJob.count({ where: { listingId: listing.id } }),
    ).toBe(0);
  });
});

describe("listing property details", () => {
  it("persists the additional specifications, marketing details, and video", async () => {
    const agent = await tracker.createUser("AGENT");
    const wilayah = await tracker.createWilayah();
    actAs(agent);

    const result = await createListing({
      title: "Tanah Hook Strategis di Gianyar",
      description:
        "Tanah strategis dengan akses mobil dan posisi hook dekat pusat kota.",
      purpose: "JUAL",
      rentPeriod: "",
      propertyType: "TANAH",
      priceIdr: "250000000",
      priceUnit: "PER_ARE",
      landAreaM2: "500",
      facingDirections: ["UTARA", "TIMUR"],
      roadWidthM: "5",
      roadAccess: "MOBIL",
      isCorner: "YA",
      frontageWidthM: "20",
      landLengthM: "25",
      landZone: "KUNING",
      sellingPoints: ["Dekat pusat kota"],
      additionalBenefits: ["Akses dua arah"],
      videoUrl: "https://res.cloudinary.com/demo/video/upload/tanah.mp4",
      certificate: "SHM",
      provinceId: wilayah.province.id,
      cityId: wilayah.city.id,
      districtId: "",
      villageId: "",
      address: "Jl. Uji Properti No. 10, Gianyar",
      latitude: "",
      longitude: "",
      photos: [],
    });

    expect(result.ok).toBe(true);
    if (!result.ok || !result.id) return;
    const listing = await db.listing.findUniqueOrThrow({
      where: { id: result.id },
    });
    expect(listing).toMatchObject({
      priceUnit: "PER_ARE",
      facingDirections: ["UTARA", "TIMUR"],
      roadWidthM: 5,
      roadAccess: "MOBIL",
      isCorner: true,
      frontageWidthM: 20,
      landLengthM: 25,
      landZone: "KUNING",
      sellingPoints: ["Dekat pusat kota"],
      additionalBenefits: ["Akses dua arah"],
      videoUrl: "https://res.cloudinary.com/demo/video/upload/tanah.mp4",
    });
  });
});
