import { Resend } from "resend";

import { logger } from "@/lib/logger";

const DEFAULT_FROM = "RumahPost <onboarding@resend.dev>";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
}

/**
 * Sends a transactional email via Resend when RESEND_API_KEY is set;
 * otherwise logs and resolves (dev/CI-safe, no network).
 *
 * NEVER throws: a failed notification must not fail the action (payment
 * approval, cron) that triggered it.
 */
export async function sendEmail({
  to,
  subject,
  html,
}: SendEmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    logger.info("mailer.dev_skip", { to, subject });
    return;
  }
  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({
      from: process.env.EMAIL_FROM ?? DEFAULT_FROM,
      to,
      subject,
      html,
    });
    if (error) throw new Error(error.message);
  } catch (error) {
    logger.error("mailer.send_failed", { to, subject, error });
  }
}
