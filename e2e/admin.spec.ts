import { test, expect } from "@playwright/test";

import { loginAdmin, registerAgent, uniqueSuffix } from "./helpers";

test("admin settings edit persists across reload", async ({ page }) => {
  await loginAdmin(page);
  await page.goto("/admin/pengaturan");

  // Keep "BCA" as a substring at every instant: billing.spec asserts the
  // payment card shows the bank name via a substring match, and the suite
  // runs fully parallel — a disjoint temp value would race it.
  const tempName = `BCA E2E ${uniqueSuffix()}`;
  const bankName = page.getByLabel("Nama Bank");
  await bankName.fill(tempName);
  await page.getByRole("button", { name: "Simpan Pengaturan" }).click();
  await expect(page.getByText("Tersimpan.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Nama Bank")).toHaveValue(tempName);

  // Restore the seeded value so reruns and other specs see canonical data.
  await page.getByLabel("Nama Bank").fill("BCA");
  await page.getByRole("button", { name: "Simpan Pengaturan" }).click();
  await expect(page.getByText("Tersimpan.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Nama Bank")).toHaveValue("BCA");
});

test("suspended agent cannot log in", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const agent = await registerAgent(page);

  // Admin suspends the agent from /admin/agen.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await loginAdmin(adminPage);
  await adminPage.goto("/admin/agen");
  const row = adminPage.getByRole("row").filter({ hasText: agent.email });
  await row.getByRole("button", { name: `Tangguhkan ${agent.name}` }).click();
  await expect(row.getByText("Ditangguhkan")).toBeVisible();
  await adminContext.close();

  // A fresh session for the suspended agent is rejected with the Bahasa error.
  const anonContext = await browser.newContext();
  const anon = await anonContext.newPage();
  await anon.goto("/masuk");
  await anon.getByLabel("Email").fill(agent.email);
  await anon.getByLabel("Password").fill("rahasia-aman-123");
  await anon.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(anon.getByText("Akun Anda ditangguhkan")).toBeVisible();
  expect(anon.url()).toContain("/masuk");
  await anonContext.close();
});

test("admin agent list links each agent to a WhatsApp chat", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const agent = await registerAgent(page);

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await loginAdmin(adminPage);
  await adminPage.goto("/admin/agen");

  const row = adminPage.getByRole("row").filter({ hasText: agent.email });
  const whatsapp = row.getByRole("link", {
    name: `Hubungi ${agent.name} via WhatsApp`,
  });

  // Registration typed "0812-3456-7890"; wa.me only accepts E.164 digits, so
  // the link has to carry the NORMALIZED number rather than the input.
  const expectedText = encodeURIComponent(
    `Halo ${agent.name}, saya dari tim RumahPost.`,
  );
  await expect(whatsapp).toHaveAttribute(
    "href",
    `https://wa.me/6281234567890?text=${expectedText}`,
  );
  // Opening WhatsApp must not navigate the admin away from the list.
  await expect(whatsapp).toHaveAttribute("target", "_blank");

  await adminContext.close();
});
