import { redirect } from "next/navigation";

import { AdminShell } from "@/app/(admin)/admin-shell";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

// Defense in depth: middleware already gates /admin, but re-check here so
// admin pages never render for non-admins.
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  if (!session?.user) redirect("/masuk");
  if (session.user.role !== "ADMIN") redirect("/dashboard");

  const pendingCount = await db.payment.count({
    where: { status: "UNDER_REVIEW" },
  });

  return (
    <AdminShell
      adminName={session.user.name ?? "Admin"}
      pendingCount={pendingCount}
    >
      {children}
    </AdminShell>
  );
}
