import { bearerMatches } from "@/lib/bearer-auth";
import { logger } from "@/lib/logger";
import {
  processDueAutopostJobs,
  reconcileStaleJobs,
} from "@/lib/social/autopost";
import { sweepStaleRenderTempDirs } from "@/lib/video/tmp-reaper";

// Autopost queue worker. Two callers:
//  - POST with `Authorization: Bearer ${JOBS_SECRET}` — the fire-and-forget
//    kick right after enqueue, and the e2e suite.
//  - GET with `Bearer ${CRON_SECRET}` — the Vercel 1-minute cron
//    (vercel.json); Vercel crons can only issue GETs and attach CRON_SECRET.
// Both claim up to 3 due jobs, process them sequentially, then reconcile
// stale SENT jobs. Overlapping invocations are safe: the claim is an atomic
// conditional updateMany.

// Rendering up to 3 reels sequentially can take minutes — opt out of
// the short serverless default on Vercel.
export const maxDuration = 300;

/**
 * Reclaims leaked renderListingReel temp directories (see tmp-reaper.ts).
 * This worker route already runs on a schedule, so it is the natural place
 * to piggyback the sweep rather than standing up new infrastructure. Wrapped
 * so a sweep failure can never stop job processing — sweepStaleRenderTempDirs
 * already catches its own errors, but this call site does not rely on that.
 */
async function sweepRenderTempDirs(): Promise<void> {
  try {
    const { swept } = await sweepStaleRenderTempDirs();
    if (swept > 0) logger.info("jobs.process.tmp_swept", { swept });
  } catch (error) {
    logger.error("jobs.process.tmp_sweep_failed", { error });
  }
}

async function runWorker(): Promise<Response> {
  const counts = await processDueAutopostJobs();
  const { reconciled } = await reconcileStaleJobs();
  const result = { ...counts, reconciled };
  logger.info("jobs.process.run", result);
  await sweepRenderTempDirs();
  return Response.json(result);
}

export async function POST(request: Request) {
  if (!bearerMatches(request, process.env.JOBS_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return runWorker();
}

export async function GET(request: Request) {
  if (
    !bearerMatches(request, process.env.CRON_SECRET) &&
    !bearerMatches(request, process.env.JOBS_SECRET)
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return runWorker();
}
