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

import { reshareListing } from "@/actions/autopost";
import { choosePlan } from "@/actions/billing";
import { createListing } from "@/actions/listings";
import { startConnect } from "@/actions/social";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

import { createTracker } from "@/lib/__tests__/helpers/db-fixtures";

// Sessions are stateless JWTs: suspending an agent cannot revoke the token,
// so every agent action must re-check User.suspendedAt via the shared
// requireAgent guard (src/lib/agent-guard.ts). One suspended agent, all
// action modules.

const mockedAuth = auth as unknown as MockedFunction<
  () => Promise<Session | null>
>;

const tracker = createTracker();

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

const SUSPENDED_ERROR = "Akun Anda ditangguhkan";

async function createSuspendedAgent() {
  const agent = await tracker.createUser("AGENT");
  await db.user.update({
    where: { id: agent.id },
    data: { suspendedAt: new Date() },
  });
  return agent;
}

function validListingInput(wilayah: {
  province: { id: string };
  city: { id: string };
}) {
  return {
    title: "Rumah Uji Suspensi",
    description: "Deskripsi iklan uji penangguhan akun agen properti.",
    purpose: "JUAL" as const,
    rentPeriod: null,
    propertyType: "RUMAH" as const,
    priceIdr: "1000000000",
    certificate: null,
    provinceId: wilayah.province.id,
    cityId: wilayah.city.id,
    districtId: null,
    address: "Jl. Uji Suspensi No. 1",
    photos: [],
  };
}

describe("suspended agent is blocked across the action modules", () => {
  it("createListing (listings) returns the suspension error, no row created", async () => {
    const agent = await createSuspendedAgent();
    const wilayah = await tracker.createWilayah();
    actAs(agent);

    const result = await createListing(validListingInput(wilayah));

    expect(result).toEqual({ ok: false, error: SUSPENDED_ERROR });
    expect(await db.listing.count({ where: { agentId: agent.id } })).toBe(0);
  });

  it("startConnect (social) returns the suspension error", async () => {
    const agent = await createSuspendedAgent();
    actAs(agent);

    const result = await startConnect("INSTAGRAM");
    expect(result).toEqual({ ok: false, error: SUSPENDED_ERROR });
  });

  it("choosePlan (billing) returns the suspension error, no subscription created", async () => {
    const agent = await createSuspendedAgent();
    const plan = await tracker.createPlan();
    actAs(agent);

    const result = await choosePlan(plan.code);

    expect(result).toEqual({ ok: false, error: SUSPENDED_ERROR });
    expect(
      await db.subscription.count({ where: { agentId: agent.id } }),
    ).toBe(0);
  });

  it("reshareListing (autopost) returns the suspension error", async () => {
    const agent = await createSuspendedAgent();
    const wilayah = await tracker.createWilayah();
    const listing = await tracker.createListing(agent.id, wilayah, "PUBLISHED");
    actAs(agent);

    const result = await reshareListing(listing.id);
    expect(result).toEqual({ ok: false, error: SUSPENDED_ERROR });
    expect(
      await db.autopostJob.count({ where: { listingId: listing.id } }),
    ).toBe(0);
  });

  it("an unsuspended agent passes the same guard (control)", async () => {
    const agent = await tracker.createUser("AGENT");
    const wilayah = await tracker.createWilayah();
    actAs(agent);

    const result = await createListing(validListingInput(wilayah));
    expect(result).toMatchObject({ ok: true });
  });

  it("an unsuspended admin inherits agent action access", async () => {
    const admin = await tracker.createUser("ADMIN");
    const wilayah = await tracker.createWilayah();
    actAs(admin);

    const result = await createListing(validListingInput(wilayah));

    expect(result).toMatchObject({ ok: true });
    expect(await db.listing.count({ where: { agentId: admin.id } })).toBe(1);
  });
});
