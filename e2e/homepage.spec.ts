import { test, expect } from "@playwright/test";

test("homepage renders RumahPost heading", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "RumahPost", level: 1 }),
  ).toBeVisible();
});
