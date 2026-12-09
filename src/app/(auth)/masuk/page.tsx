import type { Metadata } from "next";

import { isGoogleAuthConfigured } from "@/lib/auth.config";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Masuk",
};

export default async function MasukPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  // Auth.js redirects here with ?error=AccessDenied when the signIn callback
  // returns false — which only happens for suspended accounts (Google flow).
  const initialError =
    error === "AccessDenied" ? "Akun Anda ditangguhkan" : null;
  const googleEnabled = isGoogleAuthConfigured();
  return (
    <LoginForm initialError={initialError} googleEnabled={googleEnabled} />
  );
}
