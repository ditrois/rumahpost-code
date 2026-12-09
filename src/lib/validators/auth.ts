import { z } from "zod";
import { normalizeWhatsapp } from "@/lib/format";

const emailField = z.email("Format email tidak valid");

const whatsappField = z
  .string("Nomor WhatsApp wajib diisi")
  .refine(
    (value) => normalizeWhatsapp(value) !== null,
    "Nomor WhatsApp tidak valid (contoh: 0812-3456-7890)",
  );

export const registerSchema = z.object({
  name: z.string("Nama wajib diisi").trim().min(2, "Nama minimal 2 karakter"),
  email: emailField,
  whatsapp: whatsappField,
  password: z
    .string("Password wajib diisi")
    .min(8, "Password minimal 8 karakter"),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string("Password wajib diisi").min(1, "Password wajib diisi"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const completeProfileSchema = z.object({
  whatsapp: whatsappField,
  agencyName: z.string().trim().max(100, "Nama agensi terlalu panjang").optional(),
});

export type CompleteProfileInput = z.infer<typeof completeProfileSchema>;
