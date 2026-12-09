import { describe, expect, it } from "vitest";

import { safeJsonLdString } from "@/lib/seo";

describe("safeJsonLdString", () => {
  const payload = {
    description: '</script><script>alert(1)</script>',
  };
  const serialized = safeJsonLdString(payload);

  it("emits no literal < or > (cannot break out of the script tag)", () => {
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
  });

  it("emits no literal & (defense in depth)", () => {
    expect(safeJsonLdString({ a: "Tom & Jerry" })).not.toContain("&");
  });

  it("round-trips through JSON.parse to the original value", () => {
    expect(JSON.parse(serialized)).toEqual(payload);
    expect(JSON.parse(safeJsonLdString({ a: "Tom & Jerry <b>" }))).toEqual({
      a: "Tom & Jerry <b>",
    });
  });

  it("leaves benign JSON-LD unchanged in meaning", () => {
    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "RealEstateListing",
      offers: { price: 1500000000, priceCurrency: "IDR" },
    };
    expect(JSON.parse(safeJsonLdString(jsonLd))).toEqual(jsonLd);
  });
});
