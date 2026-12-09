import type { Metadata } from "next";

import { PlansEditor } from "@/app/(admin)/admin/pengaturan/plans-editor";
import { SettingsForm } from "@/app/(admin)/admin/pengaturan/settings-form";
import { db } from "@/lib/db";

export const metadata: Metadata = {
  title: "Pengaturan",
};

export default async function AdminPengaturanPage() {
  const [settingRows, plans] = await Promise.all([
    db.appSetting.findMany(),
    db.subscriptionPlan.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  const settings = Object.fromEntries(
    settingRows.map((row) => [row.key, row.value]),
  );

  return (
    <div className="flex flex-col gap-8">
      <SettingsForm
        initial={{
          bank_name: settings.bank_name ?? "",
          bank_account_number: settings.bank_account_number ?? "",
          bank_account_holder: settings.bank_account_holder ?? "",
          qris_image_url: settings.qris_image_url ?? "",
          // Missing row = enabled (same default the autopost pipeline uses).
          autopost_enabled:
            settings.autopost_enabled === "false" ? "false" : "true",
        }}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-bold tracking-tight text-foreground">
          Paket Langganan
        </h2>
        <PlansEditor
          plans={plans.map((plan) => ({
            id: plan.id,
            code: plan.code,
            name: plan.name,
            priceIdr: plan.priceIdr,
            maxActiveListings: plan.maxActiveListings,
            maxChannels: plan.maxChannels,
            postsPerDay: plan.postsPerDay,
            isActive: plan.isActive,
          }))}
        />
      </section>
    </div>
  );
}
