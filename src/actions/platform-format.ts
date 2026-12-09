"use server";

import { revalidatePath } from "next/cache";

import { requireAgent } from "@/lib/agent-guard";
import {
  savePlatformFormatsFor,
  type PlatformFormatInput,
  type PlatformFormatResult,
} from "@/lib/posting/platform-format";
import { safeAction } from "@/lib/safe-action";

// NOTE: do not re-export types from this file (`export type { X }`). Next's
// "use server" transform builds its runtime export list from every export
// name, so a re-exported type becomes a registerServerReference call against
// a binding type erasure already removed — the module then throws "X is not
// defined" on first evaluation, with typecheck, lint and build all passing.
// Consumers import these types from @/lib/posting/platform-format directly.

async function savePlatformFormatsInner(
  input: PlatformFormatInput,
): Promise<PlatformFormatResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const result = await savePlatformFormatsFor(agent.agentId, input);
  if (result.ok) revalidatePath("/dashboard/posting/pengaturan");
  return result;
}

export const savePlatformFormats = safeAction(
  "action.platform_format.save",
  savePlatformFormatsInner,
);
