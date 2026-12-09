import type { Metadata } from "next";

import { isGoogleAuthConfigured } from "@/lib/auth.config";

import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Daftar",
};

export default function DaftarPage() {
  const googleEnabled = isGoogleAuthConfigured();
  return <RegisterForm googleEnabled={googleEnabled} />;
}
