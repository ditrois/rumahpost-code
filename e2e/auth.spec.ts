import { test, expect, type Page } from "@playwright/test";

function uniqueSuffix() {
  return `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

async function registerAgent(page: Page) {
  const suffix = uniqueSuffix();
  const name = `Agen Tes ${suffix}`;
  await page.goto("/daftar");
  await page.getByLabel("Nama", { exact: true }).fill(name);
  await page.getByLabel("Email").fill(`agen-${suffix}@example.com`);
  await page.getByLabel("Nomor WhatsApp").fill("0812-3456-7890");
  await page.getByLabel("Password").fill("rahasia-aman-123");
  await page.getByRole("button", { name: "Daftar" }).click();
  await page.waitForURL("**/dashboard");
  return { name };
}

test("register via /daftar lands on /dashboard showing the name", async ({
  page,
}) => {
  const { name } = await registerAgent(page);
  await expect(
    page.getByRole("heading", { name: "Dashboard", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(`Selamat datang, ${name}`)).toBeVisible();
});

test("login with seeded admin via /masuk lands on /dashboard", async ({
  page,
}) => {
  await page.goto("/masuk");
  await page.getByLabel("Email").fill("admin@propertiku.local");
  await page.getByLabel("Password").fill("admin12345");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await expect(
    page.getByRole("heading", { name: "Dashboard", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Admin", { exact: true })).toBeVisible();
});

test("ADMIN can open every agent dashboard page", async ({ page }) => {
  await page.goto("/masuk");
  await page.getByLabel("Email").fill("admin@propertiku.local");
  await page.getByLabel("Password").fill("admin12345");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL("**/dashboard");

  const pages = [
    ["/dashboard/iklan", "Iklan Saya"],
    ["/dashboard/iklan/baru", "Pasang Iklan"],
    ["/dashboard/sosial", "Sosial Media"],
    ["/dashboard/posting", "Posting"],
    ["/dashboard/posting/pengaturan", "Pengaturan Posting"],
    ["/dashboard/langganan", "Langganan"],
  ] as const;

  for (const [path, heading] of pages) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(
      page.getByRole("heading", { name: heading, level: 1 }),
    ).toBeVisible();
  }
});

test("wrong password shows an Indonesian error on /masuk", async ({ page }) => {
  await page.goto("/masuk");
  await page.getByLabel("Email").fill("admin@propertiku.local");
  await page.getByLabel("Password").fill("password-salah");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.getByText("Email atau password salah.")).toBeVisible();
});

test("signed-in AGENT visiting /admin is redirected to /dashboard", async ({
  page,
}) => {
  await registerAgent(page);
  await page.goto("/admin");
  await page.waitForURL("**/dashboard");
  await expect(
    page.getByRole("heading", { name: "Dashboard", level: 1 }),
  ).toBeVisible();
});

test("anonymous visitor to /admin is redirected to /masuk", async ({
  page,
}) => {
  await page.goto("/admin");
  await page.waitForURL("**/masuk");
  await expect(
    page.getByRole("button", { name: "Masuk", exact: true }),
  ).toBeVisible();
});

test("anonymous visitor to /dashboard is redirected to /masuk", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page.waitForURL("**/masuk");
});

test("Keluar signs the user out", async ({ page }) => {
  await registerAgent(page);
  await page.getByRole("button", { name: "Keluar" }).click();
  await page.waitForURL(/\/$/);
  await page.goto("/dashboard");
  await page.waitForURL("**/masuk");
});
