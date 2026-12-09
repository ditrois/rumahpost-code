"use server";

import { revalidatePath } from "next/cache";

import { requireAgent } from "@/lib/agent-guard";
import { importRumah123For } from "@/lib/import-rumah123/run-import";
import type { ImportRumah123Result } from "@/lib/import-rumah123/types";
import { safeAction } from "@/lib/safe-action";

// NOTE: do not re-export types from this file (`export type { X }`). Next's
// "use server" transform builds its runtime export list from every export
// name, so a re-exported type is emitted as a real
// `registerServerReference(X, ...)` call against a binding that type
// erasure already removed — the module then throws "X is not defined" the
// first time it is evaluated. Type-checking and `next build` both pass; it
// only fails at runtime. Consumers import these types from
// @/lib/import-rumah123/types directly. (Inline `export type X = ...`
// declarations are fine — those never enter the export list.)

// Only export, same reasoning as src/actions/posting-config.ts: the real
// logic lives in the plain module src/lib/import-rumah123/run-import.ts
// (which takes an authorisation-free `agentId`), and this is its only
// sanctioned caller — authenticate first, then hand off the agent's own id.
async function importRumah123Inner(formData: FormData): Promise<ImportRumah123Result> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Pilih file ZIP hasil ekspor Rumah123 terlebih dahulu." };
  }

  const zipBuffer = Buffer.from(await file.arrayBuffer());
  const result = await importRumah123For(agent.agentId, zipBuffer);
  if (result.ok && result.report.summary.published + result.report.summary.draft > 0) {
    revalidatePath("/dashboard/iklan");
  }
  return result;
}

export const importRumah123 = safeAction("action.import_rumah123.run", importRumah123Inner);
