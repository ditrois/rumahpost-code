import { bearerMatches } from "@/lib/bearer-auth";
import { logger } from "@/lib/logger";
import { claimDueSlots } from "@/lib/posting/claim-slots";

// Slot tick — runs every 5 minutes, matching the slot grid so no slot can
// fall between ticks. Overlapping invocations are safe: the claim is an
// atomic conditional updateMany.
//
// GET with CRON_SECRET (schedulers that can only issue GETs) or POST with
// JOBS_SECRET (manual/ops kicks), mirroring /api/jobs/process.

async function run(): Promise<Response> {
  const result = await claimDueSlots();
  logger.info("jobs.slots.run", result);
  return Response.json(result);
}

export async function POST(request: Request) {
  if (!bearerMatches(request, process.env.JOBS_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return run();
}

export async function GET(request: Request) {
  if (
    !bearerMatches(request, process.env.CRON_SECRET) &&
    !bearerMatches(request, process.env.JOBS_SECRET)
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return run();
}
