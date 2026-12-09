import { describe, it, expect } from "vitest";
import { buildListingSlug, extractSlugSuffix } from "../listing-slug";

describe("buildListingSlug()", () => {
  it("builds slugified-title plus 6-char base36 suffix", () => {
    const slug = buildListingSlug("Rumah Mewah di Jakarta Selatan!");
    expect(slug).toMatch(/^rumah-mewah-di-jakarta-selatan-[0-9a-z]{6}$/);
  });

  it("returns just the suffix when the title has no usable characters", () => {
    const slug = buildListingSlug("!!!");
    expect(slug).toMatch(/^[0-9a-z]{6}$/);
  });

  it("generates distinct suffixes across calls", () => {
    const suffixes = new Set(
      Array.from({ length: 50 }, () =>
        extractSlugSuffix(buildListingSlug("Rumah Dijual")),
      ),
    );
    expect(suffixes.size).toBe(50);
  });
});

describe("extractSlugSuffix()", () => {
  it("extracts the trailing suffix from a full slug", () => {
    expect(extractSlugSuffix("rumah-mewah-jakarta-abc123")).toBe("abc123");
  });

  it("extracts a suffix-only slug", () => {
    expect(extractSlugSuffix("abc123")).toBe("abc123");
  });

  it("round-trips a built slug", () => {
    const slug = buildListingSlug("Apartemen 2BR Sudirman");
    expect(slug.endsWith(`-${extractSlugSuffix(slug)}`)).toBe(true);
  });

  it("returns null when the trailing segment is not 6 base36 chars", () => {
    expect(extractSlugSuffix("rumah-mewah-jakarta")).toBeNull();
    expect(extractSlugSuffix("rumah-ABC123")).toBeNull();
    expect(extractSlugSuffix("rumah-abc12")).toBeNull();
  });

  it("returns null for an empty string", () => {
    expect(extractSlugSuffix("")).toBeNull();
  });
});
