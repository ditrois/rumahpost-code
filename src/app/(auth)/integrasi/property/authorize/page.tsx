import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PropertyConsent } from "@/app/(auth)/integrasi/property/authorize/property-consent";
import { auth } from "@/lib/auth";
import { getActivePlan } from "@/lib/billing";
import { canUseAgentFeatures } from "@/lib/role-access";

export const metadata: Metadata = {
  title: "Hubungkan Devi Property",
};

export const dynamic = "force-dynamic";

/**
 * Consent screen for the ditrois/property connect flow.
 *
 * The agent authenticates HERE, so property never sees a RumahPost password.
 * An unauthenticated visitor is sent to login with a callback back to this
 * exact URL, so the query string survives the round trip.
 */
export default async function PropertyAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<{
    client_id?: string;
    redirect_uri?: string;
    state?: string;
    source_user_id?: string;
  }>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value) as [string, string][],
  ).toString();
  const selfUrl = `/integrasi/property/authorize?${query}`;

  const session = await auth();
  if (!session?.user) {
    redirect(`/masuk?callbackUrl=${encodeURIComponent(selfUrl)}`);
  }
  if (!canUseAgentFeatures(session.user.role)) {
    redirect("/dashboard");
  }

  const clientId = process.env.PROPERTY_CLIENT_ID;
  const invalid =
    !clientId ||
    params.client_id !== clientId ||
    !params.redirect_uri ||
    !params.source_user_id;

  if (invalid) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-3 p-8 text-center">
        <h1 className="font-heading text-xl font-bold">Permintaan tidak valid</h1>
        <p className="text-sm text-muted-foreground">
          Tautan koneksi tidak lengkap atau tidak dikenali. Ulangi dari
          pengaturan integrasi di Devi Property.
        </p>
      </div>
    );
  }

  const plan = await getActivePlan(session.user.id);

  return (
    <PropertyConsent
      agentName={session.user.name ?? session.user.email ?? "Akun Anda"}
      planName={plan?.name ?? null}
      maxActiveListings={plan?.maxActiveListings ?? 0}
      redirectUri={params.redirect_uri!}
      state={params.state ?? ""}
      sourceUserId={params.source_user_id!}
    />
  );
}
