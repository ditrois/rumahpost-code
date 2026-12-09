import "dotenv/config";
import { expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

export function uniqueSuffix() {
  return `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

/**
 * Registers a fresh agent via /daftar. The agent-profile slug is derived
 * from the name exactly like the server does (slugify) — unique names make
 * collision suffixes impossible.
 */
export async function registerAgent(page: Page) {
  const suffix = uniqueSuffix();
  const name = `Agen Iklan ${suffix}`;
  const email = `agen-iklan-${suffix}@example.com`;
  await page.goto("/daftar");
  await page.getByLabel("Nama", { exact: true }).fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Nomor WhatsApp").fill("0812-3456-7890");
  await page.getByLabel("Password").fill("rahasia-aman-123");
  await page.getByRole("button", { name: "Daftar" }).click();
  await page.waitForURL("**/dashboard");
  return { name, email, slug: `agen-iklan-${suffix}` };
}

/** Logs in as the seeded admin user. */
export async function loginAdmin(page: Page) {
  await page.goto("/masuk");
  await page.getByLabel("Email").fill("admin@propertiku.local");
  await page.getByLabel("Password").fill("admin12345");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

/**
 * Gives the agent an ACTIVE 30-day "pro" subscription directly via Prisma
 * (same pattern as global-setup) so publish flows pass with real
 * subscription enforcement on.
 */
export async function activateSubscriptionFor(email: string) {
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const plan = await prisma.subscriptionPlan.findUniqueOrThrow({
      where: { code: "pro" },
    });
    const now = new Date();
    await prisma.subscription.create({
      data: {
        agentId: user.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: now,
        endsAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    return plan.maxChannels;
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Enables auto-posting for an agent by inserting an active
 * AgentPostingConfig directly, the same shortcut activateSubscriptionFor
 * and connectSocialAccountsFor take for their own preconditions.
 * claimDueSlots gates on AgentPostingConfig.isActive (the agent's
 * off-switch has to actually stop a due slot from firing), so any autopost
 * e2e flow that seeds a PostingSlot by hand needs this precondition
 * satisfied first, exactly like a real agent would by saving Pengaturan
 * Posting with the toggle on.
 */
export async function activatePostingConfigFor(email: string) {
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.agentPostingConfig.upsert({
      where: { agentId: user.id },
      create: { agentId: user.id, isActive: true },
      update: { isActive: true },
    });
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Connects social channels for an agent by inserting SocialAccounts (and a
 * zernioProfileId) directly — the OAuth round-trip is covered by
 * social.spec.ts; autopost tests only need connected channels to exist.
 * Account ids match the zernio-mock convention (zacc-{platform}-{profile}).
 */
export async function connectSocialAccountsFor(
  email: string,
  platforms: ("INSTAGRAM" | "FACEBOOK" | "TIKTOK" | "TWITTER" | "THREADS" | "YOUTUBE")[],
) {
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { agentProfile: true },
    });
    const profileId = `zp-e2e-${uniqueSuffix()}`;
    await prisma.agentProfile.update({
      where: { userId: user.id },
      data: { zernioProfileId: profileId },
    });
    const accounts = [];
    for (const platform of platforms) {
      accounts.push(
        await prisma.socialAccount.create({
          data: {
            agentId: user.id,
            zernioAccountId: `zacc-${platform.toLowerCase()}-${profileId}`,
            platform,
            displayName: `e2e-${platform.toLowerCase()}`,
            status: "CONNECTED",
          },
        }),
      );
    }
    return { profileId, accounts };
  } finally {
    await prisma.$disconnect();
  }
}

/** A 1x1 transparent PNG so photo previews resolve without real Cloudinary. */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Intercepts Cloudinary so uploads and image delivery never hit the network. */
export async function interceptCloudinary(page: Page) {
  let uploadCount = 0;
  await page.route("**://api.cloudinary.com/**", async (route) => {
    uploadCount += 1;
    // Mirror the requested upload folder (multipart field) into the fake
    // public_id so listing photos and payment proofs both look real.
    const body = route.request().postDataBuffer()?.toString("utf-8") ?? "";
    const folder =
      body.match(/name="folder"\r?\n\r?\n([^\r\n]+)/)?.[1] ?? "listings/e2e";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        public_id: `${folder}/fake-${uniqueSuffix()}-${uploadCount}`,
        secure_url: "https://res.cloudinary.com/test/image/upload/fake.jpg",
        width: 1200,
        height: 900,
      }),
    });
  });
  await page.route("**://res.cloudinary.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG }),
  );
}

export async function selectOption(
  page: Page,
  label: string | RegExp,
  option: string,
) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

export async function fillRequiredListingFields(page: Page, title: string) {
  await page.getByLabel("Judul").fill(title);
  await page
    .getByLabel("Deskripsi")
    .fill(
      "Rumah dua lantai dengan taman luas, dekat sekolah internasional dan akses tol.",
    );
  await selectOption(page, "Tipe Properti", "Rumah");
  await page.getByLabel(/^Harga/).fill("1500000000");
  await selectOption(page, "Provinsi", "DKI Jakarta");
  await selectOption(page, "Kota/Kabupaten", "Kota Jakarta Selatan");
  await page
    .getByLabel("Alamat")
    .fill("Jl. Kemang Raya No. 12, Jakarta Selatan");
}

export function listingRow(page: Page, title: string) {
  return page.getByRole("listitem").filter({ hasText: title });
}

/**
 * Creates a draft with two (intercepted) photos, publishes it from the list
 * and returns the public slug read from the edit page.
 */
export async function createAndPublishListing(page: Page, title: string) {
  await page.goto("/dashboard/iklan/baru");
  await fillRequiredListingFields(page, title);
  // Spec fields shown on the public detail page.
  await page.getByLabel("Kamar Tidur").fill("4");
  await page.getByLabel("Kamar Mandi").fill("3");
  await page.getByLabel(/Luas Tanah/).fill("250");
  await page.getByLabel(/Luas Bangunan/).fill("200");
  await page
    .getByLabel("Pilih foto", { exact: true })
    .setInputFiles([
      { name: "foto1.jpg", mimeType: "image/jpeg", buffer: TINY_PNG },
      { name: "foto2.jpg", mimeType: "image/jpeg", buffer: TINY_PNG },
    ]);
  await expect(page.getByAltText("Foto 1")).toBeVisible();
  await expect(page.getByAltText("Foto 2")).toBeVisible();
  await page.getByRole("button", { name: "Simpan Draf" }).click();
  await page.waitForURL("**/dashboard/iklan");

  const row = listingRow(page, title);
  await row.getByRole("button", { name: "Terbitkan" }).click();
  await expect(row.getByText("Terbit", { exact: true })).toBeVisible();

  await row.getByRole("link", { name: "Edit" }).click();
  await page.waitForURL("**/edit");
  const slugText = await page.getByTestId("listing-slug").textContent();
  const slug = slugText?.replace("/properti/", "").trim();
  expect(slug).toBeTruthy();
  return slug as string;
}
