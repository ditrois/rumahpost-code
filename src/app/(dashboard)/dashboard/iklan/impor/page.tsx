import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ImportRumah123Form } from "@/app/(dashboard)/dashboard/iklan/impor/import-rumah123-form";
import { auth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Impor dari Rumah123",
};

export default async function ImporRumah123Page() {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Impor dari Rumah123
        </h1>
        <p className="mt-1 text-muted-foreground">
          Unggah file ZIP hasil ekspor mass-upload Rumah123 untuk membuat iklan
          secara massal. Iklan langsung diterbitkan selama kuota paket Anda
          masih tersedia; sisanya disimpan sebagai draf.
        </p>
      </div>
      <ImportRumah123Form />
    </div>
  );
}
