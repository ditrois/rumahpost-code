import { test, expect } from "@playwright/test";

import {
  activateSubscriptionFor,
  createAndPublishListing,
  interceptCloudinary,
  registerAgent,
  uniqueSuffix,
} from "./helpers";

test("public journey: homepage, browse + filter, detail, agent, search, 404", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);

  // Agent publishes a listing (existing dashboard flow).
  await interceptCloudinary(page);
  const agent = await registerAgent(page);
  await activateSubscriptionFor(agent.email);
  const title = `Rumah Publik Kemang ${uniqueSuffix()}`;
  const slug = await createAndPublishListing(page, title);

  // Everything below is an anonymous visitor in a fresh context.
  const anonContext = await browser.newContext();
  const anon = await anonContext.newPage();
  await interceptCloudinary(anon);
  const cardLink = anon.getByRole("link", { name: new RegExp(title) });

  // (a) Homepage: hero h1 + the new card under Iklan Terbaru.
  await anon.goto("/");
  await expect(
    anon.getByRole("heading", { name: "RumahPost", level: 1 }),
  ).toBeVisible();
  await expect(
    anon.getByRole("heading", { name: "Iklan Terbaru", level: 2 }),
  ).toBeVisible();
  await expect(cardLink).toBeVisible();

  // (b) Browse page for the listing's city shows it; a high harga-min
  // filter applied through the form excludes it.
  await anon.goto("/jual/rumah/kota-jakarta-selatan");
  await expect(
    anon.getByRole("heading", {
      name: "Rumah Dijual di Jakarta Selatan",
      level: 1,
    }),
  ).toBeVisible();
  await expect(anon.getByText("properti ditemukan")).toBeVisible();
  await expect(cardLink).toBeVisible();

  await anon.getByLabel("Harga Minimum (Rp)").fill("999000000000000");
  await anon.getByRole("button", { name: "Terapkan" }).click();
  await anon.waitForURL(/harga-min=999000000000000/);
  // Untouched fields must not leak into the URL as empty params.
  expect(new URL(anon.url()).search).toBe("?harga-min=999000000000000");
  await expect(
    anon.getByText("Tidak ada properti yang cocok dengan pencarian Anda."),
  ).toBeVisible();

  // (c) Detail page: h1, full price, spec table, JSON-LD, WhatsApp link.
  await anon.goto(`/properti/${slug}`);
  await expect(anon.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(anon.getByText("Rp 1.500.000.000")).toBeVisible();
  await expect(anon.getByRole("row", { name: /Tipe Properti/ })).toContainText(
    "Rumah",
  );
  await expect(anon.getByRole("row", { name: /Kamar Tidur/ })).toContainText("4");
  await expect(anon.getByRole("row", { name: /Kamar Mandi/ })).toContainText("3");
  await expect(anon.getByRole("row", { name: /Luas Tanah/ })).toContainText(
    "250 m²",
  );
  await expect(anon.getByRole("row", { name: /Luas Bangunan/ })).toContainText(
    "200 m²",
  );

  const jsonLd = await anon
    .locator('script[type="application/ld+json"]')
    .textContent();
  expect(jsonLd).toContain('"@type":"RealEstateListing"');
  expect(jsonLd).toContain('"priceCurrency":"IDR"');
  expect(jsonLd).toContain('"price":1500000000');

  const waHref = await anon
    .getByRole("link", { name: "Hubungi via WhatsApp" })
    .getAttribute("href");
  expect(waHref).toMatch(/^https:\/\/wa\.me\/628\d+\?text=/);
  expect(waHref).toContain(encodeURIComponent(title));
  expect(waHref).toContain(encodeURIComponent(`/properti/${slug}`));

  // (d) Agent profile lists the published listing.
  await anon.goto(`/agen/${agent.slug}`);
  await expect(
    anon.getByRole("heading", { name: agent.name, level: 1 }),
  ).toBeVisible();
  await expect(cardLink).toBeVisible();

  // (e) /cari finds it by keyword.
  await anon.goto(`/cari?q=${encodeURIComponent(title)}`);
  await expect(
    anon.getByRole("heading", { name: "Cari Properti", level: 1 }),
  ).toBeVisible();
  await expect(cardLink).toBeVisible();

  // (f) /harga renders the plans read from the database, not hardcoded copy —
  // the seeded subscription_plans rows are what these names and prices come
  // from, so an empty or failed query fails here rather than shipping a
  // pricing page with no prices on it.
  await anon.goto("/harga");
  await expect(
    anon.getByRole("heading", { name: "Harga & Cara Kerja", level: 1 }),
  ).toBeVisible();
  for (const planName of ["Basic", "Pro", "Premium"]) {
    await expect(
      anon.getByRole("columnheader", { name: planName }),
    ).toBeVisible();
    await expect(
      anon.getByRole("link", { name: `Pilih ${planName}` }),
    ).toBeVisible();
  }
  await expect(anon.getByRole("row", { name: /^Harga/ })).toContainText("Rp ");
  await expect(
    anon.getByRole("link", { name: "Harga & paket" }),
  ).toBeVisible();

  // (g) Unknown listing slug is a 404 rendering the Bahasa not-found page.
  const response = await anon.goto("/properti/rumah-tidak-ada-zz99zz");
  expect(response?.status()).toBe(404);
  await expect(
    anon.getByRole("heading", { name: "Halaman tidak ditemukan" }),
  ).toBeVisible();
  await expect(
    anon.getByRole("link", { name: "Kembali ke Beranda" }),
  ).toBeVisible();

  await anonContext.close();
});
