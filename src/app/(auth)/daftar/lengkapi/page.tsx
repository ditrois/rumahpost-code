import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

import { CompleteProfileForm } from "./complete-profile-form";

export const metadata: Metadata = {
  title: "Lengkapi Profil",
};

export default async function LengkapiProfilPage() {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  const profile = await db.agentProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  if (profile) redirect("/dashboard");

  return <CompleteProfileForm />;
}
