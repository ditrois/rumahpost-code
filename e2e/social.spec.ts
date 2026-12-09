import { createHmac, randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

import { activateSubscriptionFor, registerAgent } from "./helpers";

// The Zernio API is served by the local mock route (see playwright.config.ts:
// ZERNIO_API_BASE_URL + E2E_ZERNIO_MOCK); its "OAuth" bounces the browser
// straight back to our callback with a deterministic accountId.

// The mock flow never touches zernio.com — abort any browser-initiated call
// so an accidental real integration fails loudly instead of silently.
test.beforeEach(async ({ page }) => {
  await page.route("**://zernio.com/**", (route) => route.abort());
});

/** Registers an agent with an active Pro subscription. */
async function registerSubscribedAgent(page: Page) {
  const agent = await registerAgent(page);
  const maxChannels = await activateSubscriptionFor(agent.email);
  return { ...agent, maxChannels };
}

async function connectInstagram(page: Page) {
  const instagramCard = page.getByTestId("social-card-instagram");
  await instagramCard.getByRole("button", { name: "Hubungkan" }).click();
  await page.waitForURL("**/dashboard/sosial?connected=instagram");
  await expect(instagramCard.getByText("Terhubung")).toBeVisible();
  return instagramCard;
}

test("connect and disconnect a channel through the Zernio flow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const agent = await registerSubscribedAgent(page);

  await page.getByRole("link", { name: "Sosial Media" }).click();
  await page.waitForURL("**/dashboard/sosial");
  await expect(page.getByTestId("channel-usage")).toHaveText(
    `0/${agent.maxChannels} channel terpakai`,
  );

  const instagramCard = await connectInstagram(page);
  await expect(
    page.getByText("Channel Instagram berhasil terhubung."),
  ).toBeVisible();
  await expect(instagramCard.getByText("e2e-instagram")).toBeVisible();
  await expect(page.getByTestId("channel-usage")).toHaveText(
    `1/${agent.maxChannels} channel terpakai`,
  );

  // Disconnect with the confirmation dialog.
  await instagramCard.getByRole("button", { name: "Putuskan" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("Putuskan channel Instagram?"),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Putuskan" }).click();
  await expect(
    instagramCard.getByRole("button", { name: "Hubungkan" }),
  ).toBeVisible();
  await expect(page.getByTestId("channel-usage")).toHaveText(
    `0/${agent.maxChannels} channel terpakai`,
  );
});

test("a signed Zernio webhook disconnects the channel", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const agent = await registerSubscribedAgent(page);

  await page.goto("/dashboard/sosial");
  const instagramCard = await connectInstagram(page);

  // The webhook references Zernio's account id — read it back from the DB.
  const prisma = new PrismaClient();
  let zernioAccountId: string;
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: agent.email },
    });
    const account = await prisma.socialAccount.findUniqueOrThrow({
      where: {
        agentId_platform: { agentId: user.id, platform: "INSTAGRAM" },
      },
    });
    zernioAccountId = account.zernioAccountId;
  } finally {
    await prisma.$disconnect();
  }

  // Real webhook shape: the account data is nested under `account`.
  const rawBody = JSON.stringify({
    id: randomUUID(),
    event: "account.disconnected",
    timestamp: new Date().toISOString(),
    account: {
      accountId: zernioAccountId,
      profileId: "zp-e2e-webhook",
      platform: "instagram",
      username: "e2e-instagram",
      disconnectionType: "unintentional",
      reason: "Token expired",
    },
  });
  const signature = createHmac("sha256", process.env.ZERNIO_WEBHOOK_SECRET!)
    .update(rawBody, "utf8")
    .digest("hex");

  const response = await request.post("/api/webhooks/zernio", {
    headers: {
      "content-type": "application/json",
      "x-zernio-signature": signature,
    },
    data: rawBody,
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });

  await page.goto("/dashboard/sosial");
  await expect(
    instagramCard.getByRole("button", { name: "Hubungkan" }),
  ).toBeVisible();
  await expect(page.getByTestId("channel-usage")).toHaveText(
    `0/${agent.maxChannels} channel terpakai`,
  );
});
