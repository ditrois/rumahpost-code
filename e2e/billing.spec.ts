import { test, expect, type Browser, type Page } from "@playwright/test";

import {
  createAndPublishListing,
  fillRequiredListingFields,
  interceptCloudinary,
  listingRow,
  loginAdmin,
  registerAgent,
  uniqueSuffix,
} from "./helpers";

/** Picks a plan on /dashboard/langganan and waits for the payment card. */
async function choosePlanViaUi(page: Page, planName: string) {
  await page.getByRole("link", { name: "Langganan" }).click();
  await page.waitForURL("**/dashboard/langganan");
  await page
    .locator('[data-slot="card"]', { hasText: planName })
    .filter({ has: page.getByRole("button", { name: "Pilih Paket" }) })
    .getByRole("button", { name: "Pilih Paket" })
    .click();
  await expect(
    page.getByText(`Pembayaran Paket ${planName}`),
  ).toBeVisible();
}

/**
 * Confirms payment via the QRIS-only flow: the agent taps "Saya sudah bayar"
 * and the card flips to the under-review state (there is no proof upload —
 * verification is by unique nominal).
 */
async function confirmPaidViaUi(page: Page) {
  await page.getByTestId("saya-sudah-bayar").click();
  await expect(page.getByTestId("pending-payment-status")).toHaveText(
    "Menunggu Verifikasi",
  );
}

async function openAdmin(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await interceptCloudinary(page);
  await loginAdmin(page);
  await page.goto("/admin/pembayaran");
  return { context, page };
}

test("full paid loop: choose Pro, pay, admin approves, publish succeeds", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await interceptCloudinary(page);
  const agent = await registerAgent(page);

  // Dashboard shows the no-subscription banner.
  await expect(page.getByText("Langganan belum aktif")).toBeVisible();

  await choosePlanViaUi(page, "Pro");

  // Amount = 299000 + unique code (1–999) → always "Rp 299.xxx".
  await expect(page.getByTestId("payment-amount")).toHaveText(
    /^Rp 299\.\d{3}$/,
  );

  await confirmPaidViaUi(page);

  // Admin approves from /admin/pembayaran.
  const admin = await openAdmin(browser);
  const paymentRow = admin.page
    .getByRole("row")
    .filter({ hasText: agent.name });
  await expect(paymentRow.getByText(/^Rp 299\.\d{3}$/)).toBeVisible();
  await paymentRow.getByRole("button", { name: "Setujui" }).click();
  // Approved payments leave the default Menunggu Verifikasi tab.
  await expect(paymentRow).toHaveCount(0);
  await admin.context.close();

  // Agent side now shows the active subscription and publishing works.
  await page.goto("/dashboard/langganan");
  await expect(page.getByText(/Aktif sampai/)).toBeVisible();
  await expect(page.getByText("Paket Pro", { exact: false })).toBeVisible();

  const title = `Rumah Langganan Pro ${uniqueSuffix()}`;
  await createAndPublishListing(page, title);
});

test("rejected proof shows the reason and can be re-uploaded", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await interceptCloudinary(page);
  const agent = await registerAgent(page);

  await choosePlanViaUi(page, "Basic");
  await confirmPaidViaUi(page);

  // Admin rejects with a reason.
  const admin = await openAdmin(browser);
  const paymentRow = admin.page
    .getByRole("row")
    .filter({ hasText: agent.name });
  await paymentRow.getByRole("button", { name: "Tolak" }).click();
  const dialog = admin.page.getByRole("dialog");
  await dialog
    .getByLabel("Alasan penolakan")
    .fill("Nominal transfer tidak sesuai");
  await dialog.getByRole("button", { name: "Tolak Pembayaran" }).click();
  // The dialog closes only on success. Waiting on the row alone would pass
  // spuriously while the modal keeps the background inert (hidden from the
  // accessibility tree), racing the still-in-flight rejection.
  await expect(dialog).toHaveCount(0);
  await expect(paymentRow).toHaveCount(0);
  await admin.context.close();

  // Agent sees the rejection reason and re-uploads on the same payment.
  await page.goto("/dashboard/langganan");
  await expect(
    page.getByText("Nominal transfer tidak sesuai").first(),
  ).toBeVisible();
  await confirmPaidViaUi(page);
});

test("publishing without a subscription is blocked", async ({ page }) => {
  test.setTimeout(120_000);
  await interceptCloudinary(page);
  await registerAgent(page);

  await page.goto("/dashboard/iklan/baru");
  const title = `Rumah Tanpa Langganan ${uniqueSuffix()}`;
  await fillRequiredListingFields(page, title);
  await page.getByRole("button", { name: "Simpan Draf" }).click();
  await page.waitForURL("**/dashboard/iklan");

  const row = listingRow(page, title);
  await row.getByRole("button", { name: "Terbitkan" }).click();
  await expect(row.getByText("Langganan Anda belum aktif")).toBeVisible();
  await expect(row.getByText("Draf", { exact: true })).toBeVisible();
});
