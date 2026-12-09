import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ListingForm } from "@/app/(dashboard)/dashboard/iklan/listing-form";
import { auth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Pasang Iklan",
};

export default async function BuatIklanPage() {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Pasang Iklan
        </h1>
        <p className="mt-1 text-muted-foreground">
          Lengkapi detail properti Anda. Iklan disimpan sebagai draf terlebih
          dahulu.
        </p>
      </div>
      <ListingForm mode="create" agentId={session.user.id} />
    </div>
  );
}
