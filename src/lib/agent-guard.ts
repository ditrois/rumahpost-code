import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { canUseAgentFeatures } from "@/lib/role-access";

export type AgentCheck =
  | { ok: true; agentId: string }
  | { ok: false; error: string };

export const FORBIDDEN_ERROR = "Anda tidak memiliki akses untuk aksi ini.";
export const SUSPENDED_ERROR = "Akun Anda ditangguhkan";

/**
 * Shared guard for every agent-facing server action. ADMIN inherits agent
 * capabilities. Sessions are stateless JWTs that cannot be revoked, so on
 * top of the role check this re-reads User.suspendedAt from the DB.
 */
export async function requireAgent(): Promise<AgentCheck> {
  const session = await auth();
  if (!session?.user || !canUseAgentFeatures(session.user.role)) {
    return { ok: false, error: FORBIDDEN_ERROR };
  }
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { suspendedAt: true },
  });
  if (!user) return { ok: false, error: FORBIDDEN_ERROR };
  if (user.suspendedAt) return { ok: false, error: SUSPENDED_ERROR };
  return { ok: true, agentId: session.user.id };
}
