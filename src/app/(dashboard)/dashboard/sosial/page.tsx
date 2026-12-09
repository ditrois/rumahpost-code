import { Info } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { getActivePlan } from "@/lib/billing";
import { db } from "@/lib/db";
import { canUseAgentFeatures } from "@/lib/role-access";
import { PLATFORM_META, PLATFORM_ORDER } from "@/lib/social/platforms";
import { fromZernioPlatform, toZernioPlatform } from "@/lib/social/zernio";
import { PlatformIcon } from "@/components/social/platform-icon";

import { ConnectButton, DisconnectButton } from "./channel-actions";

export const metadata: Metadata = {
  title: "Sosial Media",
};

const CALLBACK_ERROR_MESSAGES: Record<string, string> = {
  "parameter-tidak-lengkap":
    "Data dari Zernio tidak lengkap. Silakan coba hubungkan kembali.",
  "profil-tidak-ditemukan":
    "Profil Zernio tidak dikenali. Silakan coba hubungkan kembali.",
  "akun-tidak-ditemukan":
    "Akun yang dihubungkan tidak ditemukan di Zernio. Silakan coba lagi.",
  "platform-tidak-didukung": "Platform tersebut belum didukung.",
  channel_cap:
    "Kuota channel paket Anda sudah penuh. Channel baru tidak jadi dihubungkan — upgrade paket untuk menambah channel.",
  zernio: "Gagal menghubungi Zernio. Silakan coba lagi.",
};

function connectedBannerText(zernioPlatform: string): string | null {
  const platform = fromZernioPlatform(zernioPlatform);
  if (!platform) return null;
  return `Channel ${PLATFORM_META[platform].label} berhasil terhubung.`;
}

export default async function SosialPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user || !canUseAgentFeatures(session.user.role))
    redirect("/dashboard");
  const agentId = session.user.id;

  const [plan, accounts, params] = await Promise.all([
    getActivePlan(agentId),
    db.socialAccount.findMany({ where: { agentId } }),
    searchParams,
  ]);

  const accountByPlatform = new Map(
    accounts.map((account) => [account.platform, account]),
  );
  const connectedCount = accounts.filter(
    (account) => account.status === "CONNECTED",
  ).length;
  const maxChannels = plan?.maxChannels ?? 0;
  const capReached = connectedCount >= maxChannels;

  const connectDisabledReason = !plan
    ? "Aktifkan langganan untuk menghubungkan channel."
    : capReached
      ? "Kuota channel paket Anda sudah penuh. Upgrade paket untuk menambah channel."
      : null;

  const connectedParam =
    typeof params.connected === "string" ? params.connected : null;
  const errorParam = typeof params.error === "string" ? params.error : null;
  const successBanner = connectedParam
    ? connectedBannerText(connectedParam)
    : null;
  const errorBanner = errorParam
    ? (CALLBACK_ERROR_MESSAGES[errorParam] ??
      "Terjadi kesalahan. Silakan coba lagi.")
    : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Sosial Media
        </h1>
        {plan ? (
          <Badge
            variant="muted"
            data-testid="channel-usage"
            className="h-7 px-3 text-xs"
          >
            {connectedCount}/{maxChannels} channel terpakai
          </Badge>
        ) : (
          <p className="text-sm text-muted-foreground">
            Langganan belum aktif
          </p>
        )}
      </div>

      {successBanner && (
        <p
          role="status"
          className="rounded-lg border border-success/30 bg-success-tint px-4 py-3 text-sm text-success"
        >
          {successBanner}
        </p>
      )}
      {errorBanner && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {errorBanner}
        </p>
      )}

      <p className="flex items-start gap-2 rounded-lg border border-info/20 bg-info-tint px-4 py-3 text-sm text-info">
        <Info className="mt-0.5 size-4 shrink-0" />
        Saat sebuah iklan diterbitkan, sistem otomatis membuat postingan ke
        semua channel yang terhubung.
      </p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PLATFORM_ORDER.map((platform) => {
          const meta = PLATFORM_META[platform];
          const account = accountByPlatform.get(platform);
          const isConnected = account?.status === "CONNECTED";

          return (
            <Card
              key={platform}
              data-testid={`social-card-${toZernioPlatform(platform)}`}
              className="flex flex-col"
            >
              <CardHeader>
                <CardTitle className="flex items-center gap-2.5 text-base">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <PlatformIcon platform={platform} className="size-6" />
                  </span>
                  <span className="flex-1">{meta.label}</span>
                  {isConnected && <Badge variant="success">Terhubung</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex-1">
                {isConnected && account ? (
                  <div className="flex items-center gap-2">
                    {account.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={account.avatarUrl}
                        alt=""
                        className="size-8 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex size-8 items-center justify-center rounded-full bg-brand-tint text-xs font-semibold text-brand uppercase">
                        {account.displayName.slice(0, 2)}
                      </span>
                    )}
                    <p className="truncate text-sm font-medium">
                      {account.displayName}
                    </p>
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span className="size-2 rounded-full bg-muted-foreground/30" />
                    Belum terhubung
                  </p>
                )}
              </CardContent>
              <CardFooter>
                {isConnected && account ? (
                  <DisconnectButton
                    socialAccountId={account.id}
                    platformLabel={meta.label}
                  />
                ) : (
                  <ConnectButton
                    platform={platform}
                    disabled={connectDisabledReason !== null}
                    disabledReason={connectDisabledReason}
                  />
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
