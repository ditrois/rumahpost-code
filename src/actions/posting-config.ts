"use server";

import { revalidatePath } from "next/cache";

import { requireAgent } from "@/lib/agent-guard";
import {
  savePostingConfigFor,
  type PostingConfigInput,
  type PostingConfigResult,
} from "@/lib/posting/config";
import { safeAction } from "@/lib/safe-action";

// See the note in src/actions/import-rumah123.ts: re-exporting a type from
// a "use server" file makes Next emit a runtime server-reference
// registration for an erased binding, so the module throws on evaluation.
// Consumers import these types from @/lib/posting/config directly.

// Every export of a "use server" file is a potential POST endpoint the
// moment ANYTHING imports it from a client-reachable module — dead-code
// elimination at build time is not access control. So this file exports
// exactly one thing, and it authenticates before touching any agentId. The
// actual save logic (including its own authorisation-free `agentId`
// parameter) lives in the plain module src/lib/posting/config.ts, which
// this is the only sanctioned caller of.
async function savePostingConfigInner(
  input: PostingConfigInput,
): Promise<PostingConfigResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const result = await savePostingConfigFor(agent.agentId, input);
  if (result.ok) revalidatePath("/dashboard/posting/pengaturan");
  return result;
}

export const savePostingConfig = safeAction(
  "action.posting_config.save",
  savePostingConfigInner,
);
