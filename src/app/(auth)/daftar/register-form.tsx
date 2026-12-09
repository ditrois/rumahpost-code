"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2, Lock, Mail, Phone, User } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { registerAgent, loginWithGoogle } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerSchema, type RegisterInput } from "@/lib/validators/auth";

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.5 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-2 3.2-4.9 3.2-7.9Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.9 0 5.4-1 7.2-2.6l-3.6-2.7c-1 .7-2.3 1.1-3.6 1.1-2.8 0-5.1-1.9-6-4.4H2.3v2.8A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M6 14.4a6.6 6.6 0 0 1 0-4.2V7.4H2.3a11 11 0 0 0 0 9.8L6 14.4Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.6c1.6 0 3 .5 4.1 1.6l3.1-3.1A11 11 0 0 0 2.3 7.4L6 10.2c.9-2.6 3.2-4.6 6-4.6Z"
      />
    </svg>
  );
}

/** Presentational-only strength estimate (does not affect validation). */
function passwordStrength(value: string) {
  if (!value) return { score: 0, label: "", tone: "" as const };
  let score = 0;
  if (value.length >= 8) score++;
  if (value.length >= 12) score++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
  if (/\d/.test(value) || /[^A-Za-z0-9]/.test(value)) score++;
  const clamped = Math.min(score, 4);
  if (clamped <= 1) return { score: 1, label: "Kata sandi lemah", tone: "weak" as const };
  if (clamped <= 3) return { score: 3, label: "Kata sandi cukup", tone: "ok" as const };
  return { score: 4, label: "Kata sandi kuat", tone: "strong" as const };
}

export function RegisterForm({ googleEnabled = false }: { googleEnabled?: boolean }) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });

  const password = useWatch({ control, name: "password" }) ?? "";
  const strength = passwordStrength(password);

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    const result = await registerAgent(values);
    if (result?.error) setServerError(result.error);
  });

  return (
    <Card className="shadow-lg">
      <CardHeader className="text-center">
        <CardTitle className="text-2xl font-extrabold tracking-tight">
          Buat akun agen
        </CardTitle>
        <CardDescription>
          Mulai pasang iklan dan pasarkan properti Anda dalam beberapa menit.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {googleEnabled && (
          <>
            <form action={loginWithGoogle}>
              <Button
                type="submit"
                variant="outline"
                size="lg"
                className="w-full"
              >
                <GoogleIcon />
                Lanjutkan dengan Google
              </Button>
            </form>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              atau
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Nama</Label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="name"
                placeholder="Nama lengkap Anda"
                autoComplete="name"
                aria-invalid={!!errors.name}
                className="h-11 pl-9"
                {...register("name")}
              />
            </div>
            {errors.name && (
              <p className="text-sm text-destructive">{errors.name.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="nama@email.com"
                autoComplete="email"
                aria-invalid={!!errors.email}
                className="h-11 pl-9"
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p className="text-sm text-destructive">{errors.email.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="whatsapp">Nomor WhatsApp</Label>
            <div className="relative">
              <Phone className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="whatsapp"
                type="tel"
                placeholder="0812-3456-7890"
                autoComplete="tel"
                aria-invalid={!!errors.whatsapp}
                className="h-11 pl-9"
                {...register("whatsapp")}
              />
            </div>
            {errors.whatsapp && (
              <p className="text-sm text-destructive">
                {errors.whatsapp.message}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="password"
                type="password"
                placeholder="Minimal 8 karakter"
                autoComplete="new-password"
                aria-invalid={!!errors.password}
                className="h-11 pl-9"
                {...register("password")}
              />
            </div>
            {password && (
              <div className="flex flex-col gap-1.5">
                <div className="flex gap-1.5">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={
                        "h-1 flex-1 rounded-full transition-colors " +
                        (i < strength.score
                          ? strength.tone === "weak"
                            ? "bg-destructive"
                            : strength.tone === "ok"
                              ? "bg-brand"
                              : "bg-success"
                          : "bg-border")
                      }
                    />
                  ))}
                </div>
                <p
                  className={
                    "text-xs font-medium " +
                    (strength.tone === "weak"
                      ? "text-destructive"
                      : strength.tone === "ok"
                        ? "text-brand"
                        : "text-success")
                  }
                >
                  {strength.label}
                </p>
              </div>
            )}
            {errors.password && (
              <p className="text-sm text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>
          {serverError && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              {serverError}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Memproses...
              </>
            ) : (
              "Daftar"
            )}
          </Button>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            Dengan mendaftar, Anda menyetujui{" "}
            <Link
              href="/syarat-ketentuan"
              className="font-medium text-foreground hover:text-brand"
            >
              Syarat Layanan
            </Link>{" "}
            &amp;{" "}
            <Link
              href="/kebijakan-privasi"
              className="font-medium text-foreground hover:text-brand"
            >
              Kebijakan Privasi
            </Link>{" "}
            kami.
          </p>
        </form>
      </CardContent>
      <CardFooter className="justify-center">
        <p className="text-sm text-muted-foreground">
          Sudah punya akun?{" "}
          <Link
            href="/masuk"
            className="font-semibold text-brand hover:text-brand-press"
          >
            Masuk
          </Link>
        </p>
      </CardFooter>
    </Card>
  );
}
