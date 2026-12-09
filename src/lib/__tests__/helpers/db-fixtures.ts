import type {
  ListingStatus,
  SocialPlatform,
  SubscriptionPlan,
} from "@prisma/client";

import { db } from "@/lib/db";

// Fixture factory for *.integration.test.ts files (real Postgres). Every row
// uses unique identifiers and is tracked so cleanup() removes exactly what a
// test created — the suite stays self-cleaning and parallel-safe.

export function uniqueSuffix(): string {
  return `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

export function createTracker() {
  const userIds: string[] = [];
  const planIds: string[] = [];
  const cityIds: string[] = [];
  const provinceIds: string[] = [];
  const districtIds: string[] = [];
  const villageIds: string[] = [];

  async function createUser(role: "AGENT" | "ADMIN" = "AGENT") {
    const user = await db.user.create({
      data: {
        name: role === "ADMIN" ? "Admin Tes" : "Agen Tes",
        email: `tes-${role.toLowerCase()}-${uniqueSuffix()}@integration.test`,
        role,
      },
    });
    userIds.push(user.id);
    return user;
  }

  async function createPlan(
    overrides: Partial<
      Pick<
        SubscriptionPlan,
        | "priceIdr"
        | "durationDays"
        | "maxActiveListings"
        | "maxChannels"
        | "postsPerDay"
      >
    > = {},
  ) {
    const plan = await db.subscriptionPlan.create({
      data: {
        code: `test-${uniqueSuffix()}`,
        name: "Paket Tes",
        priceIdr: 299_000,
        durationDays: 30,
        maxActiveListings: 2,
        maxChannels: 4,
        sortOrder: 99,
        ...overrides,
      },
    });
    planIds.push(plan.id);
    return plan;
  }

  /**
   * An ACTIVE subscription (ends 30 days out) on a freshly created plan, so
   * a test can exercise `getActivePlan`/plan-gated behavior without relying
   * on any plan seeded outside the test. `createUser` alone attaches no
   * subscription — actions that gate on an active plan need this called
   * explicitly. Untracked on its own: it cascades away when the user is
   * deleted, before `cleanup()` removes the plan it references.
   */
  async function createActiveSubscription(
    agentId: string,
    overrides: Partial<
      Pick<
        SubscriptionPlan,
        | "priceIdr"
        | "durationDays"
        | "maxActiveListings"
        | "maxChannels"
        | "postsPerDay"
      >
    > = {},
  ) {
    const plan = await createPlan(overrides);
    const subscription = await db.subscription.create({
      data: {
        agentId,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(),
        endsAt: daysFromNow(30),
      },
    });
    return { plan, subscription };
  }

  /** Minimal province + city so listings can satisfy their wilayah FKs. */
  async function createWilayah() {
    const suffix = uniqueSuffix();
    const province = await db.province.create({
      data: {
        id: `tp-${suffix}`,
        name: "Provinsi Tes",
        slug: `provinsi-tes-${suffix}`,
      },
    });
    provinceIds.push(province.id);
    const city = await db.city.create({
      data: {
        id: `tc-${suffix}`,
        provinceId: province.id,
        name: "Kota Tes",
        slug: `kota-tes-${suffix}`,
      },
    });
    cityIds.push(city.id);
    return { province, city };
  }

  /**
   * A wilayah hierarchy with caller-chosen names, down to village.
   *
   * createWilayah above only has to satisfy a listing's foreign keys, so its
   * names are fixed placeholders. These rows instead have to be *found by
   * name*: the Rumah123 importer recovers a listing's location by matching
   * the prose in its description against these tables
   * (src/lib/import-rumah123/location.ts), so a test covering resolution
   * needs rows whose names it controls.
   *
   * Callers must put a unique suffix in the names. A developer's local
   * database is seeded with the real wilayah data, and a second province
   * literally named "Bali" would make resolution ambiguous — the test would
   * pass or fail depending on which row Postgres returned first. Suffixed
   * names cannot collide with seeded data or with a parallel test worker.
   *
   * Pass an existing province in `under` to hang a second city off it, so
   * sibling cities resolve within one province.
   */
  async function createNamedWilayah(names: {
    province?: string;
    under?: { id: string };
    city: string;
    district?: string;
    village?: string;
  }) {
    const suffix = uniqueSuffix();

    let province = names.under ?? null;
    if (!province) {
      const created = await db.province.create({
        data: {
          id: `np-${suffix}`,
          name: names.province!,
          slug: `provinsi-${suffix}`,
        },
      });
      provinceIds.push(created.id);
      province = created;
    }

    const city = await db.city.create({
      data: {
        id: `nc-${suffix}`,
        provinceId: province.id,
        name: names.city,
        slug: `kota-${suffix}`,
      },
    });
    cityIds.push(city.id);

    let district = null;
    if (names.district) {
      district = await db.district.create({
        data: {
          id: `nd-${suffix}`,
          cityId: city.id,
          name: names.district,
          slug: `kecamatan-${suffix}`,
        },
      });
      districtIds.push(district.id);
    }

    let village = null;
    if (names.village && district) {
      village = await db.village.create({
        data: {
          id: `nv-${suffix}`,
          districtId: district.id,
          name: names.village,
          slug: `desa-${suffix}`,
        },
      });
      villageIds.push(village.id);
    }

    return { province, city, district, village };
  }

  async function createListing(
    agentId: string,
    wilayah: { province: { id: string }; city: { id: string } },
    status: ListingStatus,
  ) {
    return db.listing.create({
      data: {
        agentId,
        title: "Rumah Tes Integrasi",
        slug: `rumah-tes-${uniqueSuffix()}`,
        description: "Fixture iklan untuk pengujian integrasi.",
        purpose: "JUAL",
        propertyType: "RUMAH",
        priceIdr: BigInt(1_000_000_000),
        provinceId: wilayah.province.id,
        cityId: wilayah.city.id,
        address: "Jl. Tes No. 1",
        status,
        publishedAt: status === "PUBLISHED" ? new Date() : null,
      },
    });
  }

  /** A PUBLISHED listing with one photo, owned by the given agent. */
  async function createPublishedListing(agentId: string) {
    const wilayah = await createWilayah();
    const listing = await createListing(agentId, wilayah, "PUBLISHED");
    await db.listingPhoto.create({
      data: {
        listingId: listing.id,
        cloudinaryPublicId: `listings/test-${uniqueSuffix()}`,
        secureUrl: `https://res.cloudinary.test/photo-${uniqueSuffix()}.jpg`,
        width: 800,
        height: 600,
        sortOrder: 0,
        isCover: true,
      },
    });
    return listing;
  }

  /**
   * A CONNECTED SocialAccount for the agent (INSTAGRAM by default). Cascades
   * away on user deletion, same as Subscription — no separate tracking.
   */
  async function createConnectedChannel(
    agentId: string,
    platform: SocialPlatform = "INSTAGRAM",
  ) {
    return db.socialAccount.create({
      data: {
        agentId,
        zernioAccountId: `tzacc-${uniqueSuffix()}`,
        platform,
        displayName: "Akun Tes",
        status: "CONNECTED",
        connectedAt: new Date(),
      },
    });
  }

  /**
   * An AgentPostingConfig row, ACTIVE by default. claimDueSlots joins through
   * this to gate on isActive, so any test that expects a PostingSlot to be
   * claimable needs one of these — an agent with no config row at all is
   * treated the same as isActive: false. Cascades away on user deletion, no
   * separate tracking.
   */
  async function createPostingConfig(
    agentId: string,
    overrides: Partial<{
      isActive: boolean;
      postsPerDay: number;
      timezone: string;
    }> = {},
  ) {
    return db.agentPostingConfig.create({
      data: {
        agentId,
        isActive: true,
        postsPerDay: 1,
        timezone: "Asia/Jakarta",
        ...overrides,
      },
    });
  }

  async function cleanup() {
    // Users cascade to subscriptions, payments and listings. Audit logs have
    // no FK, so remove them by actor explicitly.
    await db.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.subscriptionPlan.deleteMany({ where: { id: { in: planIds } } });
    // Leaf to root: districts and villages hang off cities, so they have to
    // go before the cities they reference.
    await db.village.deleteMany({ where: { id: { in: villageIds } } });
    await db.district.deleteMany({ where: { id: { in: districtIds } } });
    await db.city.deleteMany({ where: { id: { in: cityIds } } });
    await db.province.deleteMany({ where: { id: { in: provinceIds } } });
    userIds.length = 0;
    planIds.length = 0;
    villageIds.length = 0;
    districtIds.length = 0;
    cityIds.length = 0;
    provinceIds.length = 0;
  }

  return {
    createUser,
    createPlan,
    createActiveSubscription,
    createWilayah,
    createNamedWilayah,
    createListing,
    createPublishedListing,
    createConnectedChannel,
    createPostingConfig,
    cleanup,
  };
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export function daysFromNow(days: number, from = new Date()): Date {
  return new Date(from.getTime() + days * DAY_MS);
}
