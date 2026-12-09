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
vi.mock("@/lib/mailer", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

import {
  approvePayment,
  rejectPayment,
  updateAppSettings,
  updatePlan,
} from "@/actions/admin";
import { submitProof } from "@/actions/billing";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/mailer";

import {
  createTracker,
  daysFromNow,
  DAY_MS,
} from "@/lib/__tests__/helpers/db-fixtures";

const mockedAuth = auth as unknown as MockedFunction<
  () => Promise<Session | null>
>;
const mockedSendEmail = sendEmail as MockedFunction<typeof sendEmail>;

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

/** Agent + plan + PENDING_PAYMENT subscription + UNDER_REVIEW payment. */
async function createReviewablePayment(planOverrides = {}) {
  const agent = await tracker.createUser("AGENT");
  const plan = await tracker.createPlan(planOverrides);
  const subscription = await db.subscription.create({
    data: { agentId: agent.id, planId: plan.id, status: "PENDING_PAYMENT" },
  });
  const payment = await db.payment.create({
    data: {
      subscriptionId: subscription.id,
      agentId: agent.id,
      amountIdr: plan.priceIdr + 347,
      uniqueCode: 347,
      method: "BANK_TRANSFER",
      status: "UNDER_REVIEW",
      proofPublicId: `payment-proofs/${agent.id}/bukti`,
      proofUploadedAt: new Date(),
    },
  });
  return { agent, plan, subscription, payment };
}

describe("approvePayment", () => {
  it("approves atomically: payment APPROVED, subscription ACTIVE, audit row", async () => {
    const admin = await tracker.createUser("ADMIN");
    const { agent, plan, subscription, payment } =
      await createReviewablePayment();
    actAs(admin);

    const before = Date.now();
    const result = await approvePayment(payment.id);
    expect(result).toEqual({ ok: true });

    const updatedPayment = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(updatedPayment.status).toBe("APPROVED");
    expect(updatedPayment.reviewedById).toBe(admin.id);
    expect(updatedPayment.reviewedAt).not.toBeNull();

    const updatedSubscription = await db.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(updatedSubscription.status).toBe("ACTIVE");
    expect(updatedSubscription.startsAt!.getTime()).toBeGreaterThanOrEqual(
      before,
    );
    expect(updatedSubscription.endsAt!.getTime()).toBeCloseTo(
      updatedSubscription.startsAt!.getTime() + plan.durationDays * DAY_MS,
      -1,
    );

    const audits = await db.auditLog.findMany({
      where: { entityType: "Payment", entityId: payment.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].actorId).toBe(admin.id);
    expect(audits[0].action).toBe("payment.approve");

    expect(mockedSendEmail).toHaveBeenCalledTimes(1);
    expect(mockedSendEmail.mock.calls[0][0].to).toBe(agent.email);
  });

  it("extends the current active subscription on renewal (never overlaps)", async () => {
    const admin = await tracker.createUser("ADMIN");
    const { agent, plan, payment } = await createReviewablePayment();
    const currentEndsAt = daysFromNow(10);
    await db.subscription.create({
      data: {
        agentId: agent.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: daysFromNow(-20),
        endsAt: currentEndsAt,
      },
    });
    actAs(admin);

    expect(await approvePayment(payment.id)).toEqual({ ok: true });

    const renewed = await db.subscription.findUniqueOrThrow({
      where: { id: payment.subscriptionId },
    });
    expect(renewed.startsAt!.getTime()).toBe(currentEndsAt.getTime());
    expect(renewed.endsAt!.getTime()).toBe(
      currentEndsAt.getTime() + plan.durationDays * DAY_MS,
    );
  });

  it("rejects a double approval with a friendly error", async () => {
    const admin = await tracker.createUser("ADMIN");
    const { payment } = await createReviewablePayment();
    actAs(admin);

    expect(await approvePayment(payment.id)).toEqual({ ok: true });
    expect(await approvePayment(payment.id)).toEqual({
      ok: false,
      error: "Pembayaran ini sudah diproses.",
    });

    const audits = await db.auditLog.count({
      where: { entityType: "Payment", entityId: payment.id },
    });
    expect(audits).toBe(1);
  });

  it("denies non-admin callers", async () => {
    const { agent, payment } = await createReviewablePayment();
    actAs(agent);

    const result = await approvePayment(payment.id);
    expect(result.ok).toBe(false);
    const untouched = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(untouched.status).toBe("UNDER_REVIEW");
  });
});

describe("rejectPayment + re-submission", () => {
  it("requires a reason", async () => {
    const admin = await tracker.createUser("ADMIN");
    const { payment } = await createReviewablePayment();
    actAs(admin);

    const result = await rejectPayment(payment.id, "  ");
    expect(result).toEqual({ ok: false, error: "Alasan penolakan wajib diisi." });
  });

  it("refuses to reject an already-approved payment (race guard)", async () => {
    const admin = await tracker.createUser("ADMIN");
    const { subscription, payment } = await createReviewablePayment();
    actAs(admin);

    expect(await approvePayment(payment.id)).toEqual({ ok: true });
    mockedSendEmail.mockClear();

    expect(await rejectPayment(payment.id, "Bukti transfer buram")).toEqual({
      ok: false,
      error: "Pembayaran ini sudah diproses.",
    });

    const untouched = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(untouched.status).toBe("APPROVED");
    expect(untouched.rejectionReason).toBeNull();
    expect(
      (
        await db.subscription.findUniqueOrThrow({
          where: { id: subscription.id },
        })
      ).status,
    ).toBe("ACTIVE");

    // Only the approval audit row exists — no reject row was written.
    const audits = await db.auditLog.findMany({
      where: { entityType: "Payment", entityId: payment.id },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("payment.approve");

    // No rejection email was sent.
    expect(mockedSendEmail).not.toHaveBeenCalled();
  });

  it("rejects with reason, keeps the subscription pending, allows re-upload", async () => {
    const admin = await tracker.createUser("ADMIN");
    const { agent, subscription, payment } = await createReviewablePayment();
    actAs(admin);

    expect(
      await rejectPayment(payment.id, "Nominal transfer tidak sesuai"),
    ).toEqual({ ok: true });

    const rejected = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectionReason).toBe("Nominal transfer tidak sesuai");
    expect(
      (
        await db.subscription.findUniqueOrThrow({
          where: { id: subscription.id },
        })
      ).status,
    ).toBe("PENDING_PAYMENT");
    expect(mockedSendEmail).toHaveBeenCalledTimes(1);

    // The agent re-submits proof on the SAME payment row.
    actAs(agent);
    expect(
      await submitProof(payment.id, {
        publicId: `payment-proofs/${agent.id}/bukti-baru`,
        method: "QRIS",
      }),
    ).toEqual({ ok: true });

    const resubmitted = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(resubmitted.status).toBe("UNDER_REVIEW");
    expect(resubmitted.method).toBe("QRIS");
    expect(resubmitted.rejectionReason).toBeNull();
    expect(resubmitted.proofPublicId).toBe(
      `payment-proofs/${agent.id}/bukti-baru`,
    );
  });

  it("rejects a proof publicId that is not under the agent's own folder", async () => {
    const { agent, payment } = await createReviewablePayment();
    const other = await tracker.createUser("AGENT");
    // Put the payment back into an uploadable state.
    await db.payment.update({
      where: { id: payment.id },
      data: { status: "AWAITING_PROOF", proofPublicId: null },
    });
    actAs(agent);

    const result = await submitProof(payment.id, {
      publicId: `payment-proofs/${other.id}/bukti-orang-lain`,
      method: "BANK_TRANSFER",
    });

    expect(result.ok).toBe(false);
    const untouched = await db.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(untouched.status).toBe("AWAITING_PROOF");
    expect(untouched.proofPublicId).toBeNull();
  });
});

describe("updateAppSettings", () => {
  it("accepts the autopost_enabled kill switch key", async () => {
    const admin = await tracker.createUser("ADMIN");
    actAs(admin);

    // "true" (the enabled state) — same behavior as a missing row, so the
    // switch is left in a harmless state for whatever runs next.
    const result = await updateAppSettings({ autopost_enabled: "true" });
    expect(result).toEqual({ ok: true });

    const row = await db.appSetting.findUniqueOrThrow({
      where: { key: "autopost_enabled" },
    });
    expect(row.value).toBe("true");

    const audits = await db.auditLog.findMany({
      where: { actorId: admin.id, action: "settings.update" },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0].meta).toEqual({ keys: ["autopost_enabled"] });
  });

  it("rejects unknown setting keys", async () => {
    const admin = await tracker.createUser("ADMIN");
    actAs(admin);

    const result = await updateAppSettings({
      is_evil: "yes",
    } as unknown as Parameters<typeof updateAppSettings>[0]);
    expect(result.ok).toBe(false);
    expect(
      await db.appSetting.findUnique({ where: { key: "is_evil" } }),
    ).toBeNull();
  });
});

describe("updatePlan", () => {
  /** A full valid input built from the plan's own current values. */
  function validInput(
    plan: { name: string; priceIdr: number; maxActiveListings: number; maxChannels: number },
    overrides: { postsPerDay: number },
  ) {
    return {
      name: plan.name,
      priceIdr: plan.priceIdr,
      maxActiveListings: plan.maxActiveListings,
      maxChannels: plan.maxChannels,
      isActive: true,
      ...overrides,
    };
  }

  it("accepts and persists postsPerDay", async () => {
    const admin = await tracker.createUser("ADMIN");
    const plan = await tracker.createPlan({ postsPerDay: 1 });
    actAs(admin);

    const result = await updatePlan(
      plan.id,
      validInput(plan, { postsPerDay: 4 }),
    );
    expect(result).toEqual({ ok: true });

    const updated = await db.subscriptionPlan.findUniqueOrThrow({
      where: { id: plan.id },
    });
    expect(updated.postsPerDay).toBe(4);
  });

  it("rejects a zero postsPerDay", async () => {
    const admin = await tracker.createUser("ADMIN");
    const plan = await tracker.createPlan({ postsPerDay: 1 });
    actAs(admin);

    const result = await updatePlan(
      plan.id,
      validInput(plan, { postsPerDay: 0 }),
    );
    expect(result.ok).toBe(false);

    const untouched = await db.subscriptionPlan.findUniqueOrThrow({
      where: { id: plan.id },
    });
    expect(untouched.postsPerDay).toBe(1);
  });
});
