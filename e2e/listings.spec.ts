import { test, expect } from "@playwright/test";

import {
  activateSubscriptionFor,
  fillRequiredListingFields,
  interceptCloudinary,
  listingRow,
  registerAgent,
  TINY_PNG,
  uniqueSuffix,
} from "./helpers";

test("create draft with photos, publish, edit keeps slug, mark sold", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await interceptCloudinary(page);
  const agent = await registerAgent(page);
  await activateSubscriptionFor(agent.email);

  // Empty state CTA leads to the create form.
  await page.goto("/dashboard/iklan");
  await expect(page.getByText("Anda belum memiliki iklan")).toBeVisible();
  await page.getByRole("link", { name: "Pasang Iklan" }).click();
  await page.waitForURL("**/dashboard/iklan/baru");

  const title = `Rumah Mewah Kemang ${uniqueSuffix()}`;
  await fillRequiredListingFields(page, title);

  // Thousand-separated harga preview.
  await expect(page.getByText("Rp 1.500.000.000")).toBeVisible();

  // Upload two (intercepted) photos; first becomes the cover.
  await page
    .getByLabel("Pilih foto", { exact: true })
    .setInputFiles([
      { name: "foto1.jpg", mimeType: "image/jpeg", buffer: TINY_PNG },
      { name: "foto2.jpg", mimeType: "image/jpeg", buffer: TINY_PNG },
    ]);
  await expect(page.getByAltText("Foto 1")).toBeVisible();
  await expect(page.getByAltText("Foto 2")).toBeVisible();
  await expect(page.getByText("Sampul", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Simpan Draf" }).click();
  await page.waitForURL("**/dashboard/iklan");

  // List shows the draft with the shorthand price.
  const row = listingRow(page, title);
  await expect(row.getByText("Draf", { exact: true })).toBeVisible();
  await expect(row.getByText("Rp 1,5 M")).toBeVisible();

  // Publish from the list.
  await row.getByRole("button", { name: "Terbitkan" }).click();
  await expect(row.getByText("Terbit", { exact: true })).toBeVisible();

  // Edit: title changes, slug (public URL) does not.
  await row.getByRole("link", { name: "Edit" }).click();
  await page.waitForURL("**/edit");
  const slugBefore = await page.getByTestId("listing-slug").textContent();
  expect(slugBefore).toBeTruthy();

  const newTitle = `Rumah Asri Kemang ${uniqueSuffix()}`;
  await page.getByLabel("Judul").fill(newTitle);
  await page.getByRole("button", { name: "Simpan Perubahan" }).click();
  await page.waitForURL("**/dashboard/iklan");

  const renamedRow = listingRow(page, newTitle);
  await expect(renamedRow).toBeVisible();
  await expect(listingRow(page, title)).toHaveCount(0);

  await renamedRow.getByRole("link", { name: "Edit" }).click();
  await page.waitForURL("**/edit");
  await expect(page.getByTestId("listing-slug")).toHaveText(slugBefore!);

  // Mark sold from the list.
  await page.goto("/dashboard/iklan");
  await renamedRow.getByRole("button", { name: "Tandai Terjual" }).click();
  await expect(renamedRow.getByText("Terjual", { exact: true })).toBeVisible();
});

test("publish is blocked without photos and a draft can be deleted", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await interceptCloudinary(page);
  const agent = await registerAgent(page);
  await activateSubscriptionFor(agent.email);

  await page.goto("/dashboard/iklan/baru");
  const title = `Rumah Tanpa Foto ${uniqueSuffix()}`;
  await fillRequiredListingFields(page, title);
  await page.getByRole("button", { name: "Simpan Draf" }).click();
  await page.waitForURL("**/dashboard/iklan");

  const row = listingRow(page, title);
  await expect(row.getByText("Draf", { exact: true })).toBeVisible();

  // Publishing a draft without photos fails with an inline message.
  await row.getByRole("button", { name: "Terbitkan" }).click();
  await expect(
    row.getByText("Tambahkan minimal 1 foto sebelum menerbitkan iklan."),
  ).toBeVisible();
  await expect(row.getByText("Draf", { exact: true })).toBeVisible();

  // Deleting the draft requires confirmation, then the row disappears.
  await row.getByRole("button", { name: "Hapus" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Hapus iklan?")).toBeVisible();
  await dialog.getByRole("button", { name: "Hapus", exact: true }).click();

  await expect(listingRow(page, title)).toHaveCount(0);
  await expect(page.getByText("Anda belum memiliki iklan")).toBeVisible();
});
