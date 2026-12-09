"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowRight, Building2, Loader2, PartyPopper, Phone } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { completeProfile } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  completeProfileSchema,
  type CompleteProfileInput,
} from "@/lib/validators/auth";

export function CompleteProfileForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CompleteProfileInput>({
    resolver: zodResolver(completeProfileSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    const result = await completeProfile(values);
    if (result?.error) setServerError(result.error);
  });

  return (
    <Card className="shadow-lg">
      <CardHeader>
        <span className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-tint px-3 py-1 text-xs font-bold text-brand-press">
          <PartyPopper className="size-3.5" />
          Selamat bergabung!
        </span>
        <CardTitle className="text-2xl font-extrabold tracking-tight">
          Lengkapi profil agen
        </CardTitle>
        <CardDescription>
          Informasi ini tampil di setiap iklan dan posting sosial media Anda.
        </CardDescription>
        {/* Progress: final step of the sign-up journey */}
        <div className="mt-3 flex items-center gap-2">
          <span className="h-1.5 flex-1 rounded-full bg-brand" />
          <span className="h-1.5 flex-1 rounded-full bg-brand" />
          <span className="h-1.5 flex-1 rounded-full bg-border" />
          <span className="text-xs font-bold text-muted-foreground">2/3</span>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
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
            <Label htmlFor="agencyName">Nama Agensi (opsional)</Label>
            <div className="relative">
              <Building2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="agencyName"
                placeholder="Century21, Ray White, dll."
                autoComplete="organization"
                aria-invalid={!!errors.agencyName}
                className="h-11 pl-9"
                {...register("agencyName")}
              />
            </div>
            {errors.agencyName && (
              <p className="text-sm text-destructive">
                {errors.agencyName.message}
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
              <>
                Simpan &amp; Lanjutkan
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
