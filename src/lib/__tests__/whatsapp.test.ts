import { describe, expect, it } from "vitest";

import { buildAgentWhatsappLink, buildWhatsappLink } from "@/lib/whatsapp";

describe("buildWhatsappLink", () => {
  const link = buildWhatsappLink({
    phone: "6281234567890",
    title: "Rumah Mewah Kemang 2 Lantai",
    listingUrl: "http://localhost:3000/properti/rumah-mewah-kemang-abc123",
  });

  it("targets wa.me with the bare phone number", () => {
    expect(link.startsWith("https://wa.me/6281234567890?text=")).toBe(true);
  });

  it("URL-encodes the message (spaces and em dash)", () => {
    expect(link).toContain("Rumah%20Mewah%20Kemang%202%20Lantai");
    expect(link).toContain("%E2%80%94"); // "—" between title and URL
    expect(link).not.toContain(" ");
  });

  it("round-trips to the exact Bahasa message", () => {
    expect(new URL(link).searchParams.get("text")).toBe(
      "Halo, saya tertarik dengan Rumah Mewah Kemang 2 Lantai — http://localhost:3000/properti/rumah-mewah-kemang-abc123",
    );
  });
});

describe("buildAgentWhatsappLink", () => {
  const link = buildAgentWhatsappLink({
    phone: "6281234567890",
    agentName: "Budi Santoso",
  });

  it("targets wa.me with the bare phone number", () => {
    expect(link.startsWith("https://wa.me/6281234567890?text=")).toBe(true);
  });

  it("greets the agent by name, without assuming a subject", () => {
    // The admin clicked for their own reason; a prefilled subject would only
    // have to be deleted before typing.
    expect(new URL(link).searchParams.get("text")).toBe(
      "Halo Budi Santoso, saya dari tim RumahPost.",
    );
  });

  it("escapes a name that would otherwise break the query string", () => {
    const tricky = buildAgentWhatsappLink({
      phone: "6281234567890",
      agentName: "Ana & Co #1",
    });
    expect(tricky).not.toContain("&agentName");
    expect(tricky).not.toContain("#1");
    expect(new URL(tricky).searchParams.get("text")).toBe(
      "Halo Ana & Co #1, saya dari tim RumahPost.",
    );
  });
});
