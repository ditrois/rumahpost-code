import { NextResponse } from "next/server";
import { z } from "zod";

import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { exchangeAuthCode, secretMatches } from "@/lib/property-sync/connection";

// Exchanges a one-time authorization code for a bearer token.
//
// Public endpoint by necessity — property calls it server-to-server before
// it holds any token — so the client secret is the only thing standing
// between a stolen code and a live connection.

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  grant_type: z.literal("authorization_code"),
  code: z.string().min(1),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  redirect_uri: z.string().url(),
});

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const body = parsed.data;

  const clientId = process.env.PROPERTY_CLIENT_ID;
  const clientSecret = process.env.PROPERTY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.json({ error: "integration_disabled" }, { status: 503 });
  }
  // Constant-time on the secret: a plain compare leaks the matching prefix
  // through timing, which is enough to recover it one byte at a time.
  if (
    !secretMatches(body.client_id, clientId) ||
    !secretMatches(body.client_secret, clientSecret)
  ) {
    return NextResponse.json({ error: "invalid_client" }, { status: 401 });
  }

  const result = await exchangeAuthCode({
    code: body.code,
    redirectUri: body.redirect_uri,
  });
  if (!result.ok) {
    return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
  }

  const [agent, plan] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: result.connection.agentId },
      select: { id: true, name: true, email: true },
    }),
    getActivePlan(result.connection.agentId),
  ]);

  return NextResponse.json({
    access_token: result.accessToken,
    token_type: "Bearer",
    agent,
    plan: plan
      ? { code: plan.code, maxActiveListings: plan.maxActiveListings }
      : null,
  });
}
