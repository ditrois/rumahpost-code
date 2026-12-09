import { z } from "zod";

import { siteUrl } from "@/lib/site";
import { completeSocialConnect } from "@/lib/social/connect";

const callbackQuerySchema = z.object({
  profileId: z.string().min(1),
  accountId: z.string().min(1),
  // Zernio may also send `platform` — intentionally ignored: the platform is
  // always taken from listAccounts, never from a user-controllable query.
});

/**
 * Zernio OAuth callback. Unauthenticated by design (the agent's browser may
 * lose its session mid-OAuth): the agent is keyed on zernioProfileId and the
 * result only lands in a redirect query param.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  // Railway exposes the app through a reverse proxy, so request.url may use
  // its internal https://localhost:8080 origin. Always send the browser back
  // to the configured public site instead.
  const destination = new URL(siteUrl("/dashboard/sosial"));

  const parsed = callbackQuerySchema.safeParse({
    profileId: url.searchParams.get("profileId") ?? undefined,
    accountId: url.searchParams.get("accountId") ?? undefined,
  });
  if (!parsed.success) {
    destination.searchParams.set("error", "parameter-tidak-lengkap");
    return Response.redirect(destination);
  }

  const result = await completeSocialConnect(parsed.data);
  if (result.ok) {
    destination.searchParams.set("connected", result.platform);
  } else {
    destination.searchParams.set("error", result.errorCode);
  }
  return Response.redirect(destination);
}
