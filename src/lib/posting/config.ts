import { z } from "zod";

import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";

// The only timezones the posting scheduler (slot-generator.ts) is exercised
// against — Indonesia's three UTC offsets. Widening this later just means
// adding entries here; the scheduler itself is timezone-agnostic.
const INDONESIA_TIMEZONES = [
  "Asia/Jakarta",
  "Asia/Makassar",
  "Asia/Jayapura",
] as const;

const schema = z.object({
  isActive: z.boolean(),
  postsPerDay: z.number().int().min(0).max(50),
  timezone: z.enum(INDONESIA_TIMEZONES),
  watermarkText: z.string().trim().max(40).nullable(),
  hidePrice: z.boolean(),
  audioCategory: z.string().trim().max(60).nullable(),
});

export type PostingConfigInput = z.input<typeof schema>;
export type PostingConfigResult = { ok: true } | { ok: false; error: string };

/**
 * Saves an agent's posting config. `postsPerDay` is clamped to the agent's
 * plan so the form can never buy more renders than the subscription allows.
 *
 * Deliberately a PLAIN module, not "use server": every export of a "use
 * server" file is reachable by direct POST regardless of whether the build
 * happens to tree-shake it away, and this function takes an arbitrary
 * `agentId` with no authorisation of its own. The only sanctioned entry
 * point is the session-authenticated `savePostingConfig` action in
 * src/actions/posting-config.ts — this module must never grow a "use
 * server" directive.
 */
export async function savePostingConfigFor(
  agentId: string,
  input: PostingConfigInput,
  now: Date = new Date(),
): Promise<PostingConfigResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Pengaturan posting tidak valid." };
  }

  const plan = await getActivePlan(agentId);
  if (!plan) {
    return {
      ok: false,
      error: "Langganan aktif diperlukan untuk posting otomatis.",
    };
  }

  const postsPerDay = Math.min(parsed.data.postsPerDay, plan.postsPerDay);
  const data = { ...parsed.data, postsPerDay };

  await db.agentPostingConfig.upsert({
    where: { agentId },
    create: { agentId, ...data },
    update: data,
  });

  // Without this, re-enabling the toggle later — or lowering postsPerDay —
  // leaves stale slots that generate-slots.ts's idempotency pre-check then
  // treats as "already generated for today", so no fresh slots ever get
  // created for the rest of the day. Only unclaimed FUTURE rows are
  // removed: claimed and past slots are history and stay untouched.
  await db.postingSlot.deleteMany({
    where: { agentId, claimedAt: null, scheduledAt: { gt: now } },
  });

  return { ok: true };
}
