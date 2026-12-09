import { PrismaClient } from "@prisma/client";

// One-time backfill for issue #32.
//
// AgentPostingConfig.isActive defaults to false and nothing creates a row, so
// when scheduled posting replaced the publish-time trigger every existing
// agent silently stopped posting — no error, no notice, it simply looked
// like autoposting had broken.
//
// This restores intent for agents who had ALREADY opted into autoposting
// under the old behaviour, identified by the two things that were required
// for it: a CONNECTED channel and an ACTIVE subscription. An agent with
// neither never had autoposting, so enabling it for them would be turning on
// something they never asked for.
//
// Agents who already have a config row are left exactly as they are —
// whatever they chose themselves wins over this backfill, so re-running is
// safe and cannot flip someone's deliberate "off" back on.
//
// postsPerDay starts at 1 rather than the plan maximum: the old behaviour
// posted once per publish, so one a day is the closest match, and an agent
// who wants more can raise it. Starting at the plan cap would post up to
// five times a day for a premium agent who never asked for that.
//
//   railway run npx tsx scripts/backfill-posting-config.ts          # dry run
//   railway run npx tsx scripts/backfill-posting-config.ts --apply

const DEFAULT_POSTS_PER_DAY = 1;

async function main() {
  const apply = process.argv.includes("--apply");
  const db = new PrismaClient();

  try {
    const candidates = await db.user.findMany({
      where: {
        role: "AGENT",
        suspendedAt: null,
        agentPostingConfig: null,
        socialAccounts: { some: { status: "CONNECTED" } },
        subscriptions: {
          some: { status: "ACTIVE", endsAt: { gt: new Date() } },
        },
      },
      select: {
        id: true,
        email: true,
        _count: { select: { socialAccounts: true } },
      },
    });

    console.log(
      `${candidates.length} agent(s) had autoposting before and have no config row.`,
    );
    for (const agent of candidates) {
      console.log(`  ${agent.email}`);
    }

    if (!apply) {
      console.log("\nDry run. Re-run with --apply to write.");
      return;
    }

    for (const agent of candidates) {
      await db.agentPostingConfig.create({
        data: {
          agentId: agent.id,
          isActive: true,
          postsPerDay: DEFAULT_POSTS_PER_DAY,
        },
      });
      console.log(`  enabled ${agent.email}`);
    }
    console.log(`\nEnabled scheduled posting for ${candidates.length} agent(s).`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
