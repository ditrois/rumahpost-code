"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";

import { auth, signIn, signOut, unstable_update } from "@/lib/auth";
import { db } from "@/lib/db";
import { normalizeWhatsapp, slugify } from "@/lib/format";
import { clientIpFrom, enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import {
  completeProfileSchema,
  loginSchema,
  registerSchema,
  type CompleteProfileInput,
  type LoginInput,
  type RegisterInput,
} from "@/lib/validators/auth";

export type ActionState = { error: string };

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === "P2002"
  );
}

function credentialsErrorMessage(error: AuthError): string {
  // A CredentialsSignin thrown in `authorize` may surface directly or wrapped
  // in a CallbackRouteError — check both for our custom code.
  const causes = [error, error.cause?.err].filter(Boolean) as Array<{
    code?: string;
  }>;
  if (causes.some((cause) => cause.code === "google_only")) {
    return "Akun ini terdaftar melalui Google. Silakan masuk dengan Google.";
  }
  if (causes.some((cause) => cause.code === "suspended")) {
    return "Akun Anda ditangguhkan";
  }
  if (causes.some((cause) => cause.code === "rate_limited")) {
    return "Terlalu banyak percobaan. Coba lagi nanti.";
  }
  if (error.type === "CredentialsSignin") {
    return "Email atau password salah.";
  }
  return GENERIC_ERROR;
}

async function nextAvailableSlug(
  tx: Prisma.TransactionClient,
  name: string,
): Promise<string> {
  const base = slugify(name) || "agen";
  const existing = await tx.agentProfile.findMany({
    where: { OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }] },
    select: { slug: true },
  });
  const taken = new Set(existing.map((profile) => profile.slug));
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export async function registerAgent(
  input: RegisterInput,
): Promise<ActionState | undefined> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }

  try {
    enforceRateLimit("register", clientIpFrom(await headers()), {
      limit: 3,
      windowMs: 10 * 60_000,
    });
  } catch (error) {
    if (error instanceof RateLimitError) return { error: error.message };
    throw error;
  }

  const { name, password } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  const whatsappPhone = normalizeWhatsapp(parsed.data.whatsapp);
  if (!whatsappPhone) {
    return { error: "Nomor WhatsApp tidak valid (contoh: 0812-3456-7890)" };
  }

  const passwordHash = await bcrypt.hash(password, 10);

  try {
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name, email, passwordHash },
      });
      await tx.agentProfile.create({
        data: {
          userId: user.id,
          slug: await nextAvailableSlug(tx, name),
          whatsappPhone,
        },
      });
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { error: "Email sudah terdaftar" };
    }
    throw error;
  }

  await signIn("credentials", { email, password, redirectTo: "/dashboard" });
}

export async function loginWithCredentials(
  input: LoginInput,
): Promise<ActionState | undefined> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }

  const email = parsed.data.email.toLowerCase();
  try {
    // Per email+IP: brakes credential stuffing on one account without
    // letting an attacker lock other people out from elsewhere.
    enforceRateLimit("login", `${email}:${clientIpFrom(await headers())}`, {
      limit: 5,
      windowMs: 60_000,
    });
  } catch (error) {
    if (error instanceof RateLimitError) return { error: error.message };
    throw error;
  }

  try {
    await signIn("credentials", {
      email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: credentialsErrorMessage(error) };
    }
    throw error; // NEXT_REDIRECT on success — let Next.js handle it.
  }
}

export async function loginWithGoogle(): Promise<void> {
  await signIn("google", { redirectTo: "/dashboard" });
}

export async function logout(): Promise<void> {
  await signOut({ redirectTo: "/" });
}

export async function completeProfile(
  input: CompleteProfileInput,
): Promise<ActionState | undefined> {
  const session = await auth();
  if (!session?.user) redirect("/masuk");

  const parsed = completeProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? GENERIC_ERROR };
  }

  const whatsappPhone = normalizeWhatsapp(parsed.data.whatsapp);
  if (!whatsappPhone) {
    return { error: "Nomor WhatsApp tidak valid (contoh: 0812-3456-7890)" };
  }

  const userId = session.user.id;
  const existing = await db.agentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!existing) {
    try {
      await db.$transaction(async (tx) => {
        await tx.agentProfile.create({
          data: {
            userId,
            slug: await nextAvailableSlug(tx, session.user.name ?? "agen"),
            whatsappPhone,
            agencyName: parsed.data.agencyName || null,
          },
        });
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        // Profile already created in a parallel request — safe to continue.
      } else {
        throw error;
      }
    }
    await unstable_update({ user: { hasProfile: true } });
  }

  redirect("/dashboard");
}
