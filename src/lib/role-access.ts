import type { Role } from "@prisma/client";

/** ADMIN inherits every agent-facing capability. */
export function canUseAgentFeatures(role: Role | null | undefined): boolean {
  return role === "AGENT" || role === "ADMIN";
}
