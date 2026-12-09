"use server";

import { requireAgent } from "@/lib/agent-guard";
import { issueAuthCode } from "@/lib/property-sync/connection";
import { safeAction } from "@/lib/safe-action";

// Issues the authorization code once the agent has consented.
//
// NOTE: do not re-export types from this file (`export type { X }`). Next's
// "use server" transform builds its runtime export list from every export
// name, so a re-exported type becomes a registerServerReference call against
// a binding type erasure already removed.

export type ApprovalResult =
  | { ok: true; redirectTo: string }
  | { ok: false; error: string };

async function approvePropertyConnectionInner(input: {
  redirectUri: string;
  state: string;
  sourceUserId: string;
}): Promise<ApprovalResult> {
  const agent = await requireAgent();
  if (!agent.ok) return agent;

  // The redirect target is checked against the configured callback rather
  // than trusted from the query string: an open redirect here would hand a
  // valid authorization code to whoever crafted the link.
  const allowed = process.env.PROPERTY_REDIRECT_URI;
  if (!allowed || input.redirectUri !== allowed) {
    return { ok: false, error: "Alamat callback tidak dikenali." };
  }

  const { code } = await issueAuthCode({
    agentId: agent.agentId,
    sourceUserId: input.sourceUserId,
    redirectUri: input.redirectUri,
  });

  const target = new URL(input.redirectUri);
  target.searchParams.set("code", code);
  if (input.state) target.searchParams.set("state", input.state);
  return { ok: true, redirectTo: target.toString() };
}

export const approvePropertyConnection = safeAction(
  "action.property_connect.approve",
  approvePropertyConnectionInner,
);
