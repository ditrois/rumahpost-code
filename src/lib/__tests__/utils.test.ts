import { describe, it, expect } from "vitest";
import { cn } from "../utils";

describe("cn()", () => {
  it("merges multiple class strings", () => {
    expect(cn("foo", "bar")).toBe("foo bar");
  });

  it("merges tailwind classes, deduplicating conflicts (last wins)", () => {
    // tailwind-merge ensures the last conflicting class wins
    expect(cn("p-4", "p-8")).toBe("p-8");
  });

  it("handles conditional classes with false/undefined values", () => {
    expect(cn("base", false && "never", undefined, "visible")).toBe(
      "base visible"
    );
  });

  it("handles object syntax for conditional classes", () => {
    expect(cn({ active: true, disabled: false })).toBe("active");
  });

  it("returns empty string when no classes are provided", () => {
    expect(cn()).toBe("");
  });

  it("combines array and object syntax", () => {
    const isHovered = true;
    expect(cn("btn", { "btn-hover": isHovered }, "text-sm")).toBe(
      "btn btn-hover text-sm"
    );
  });
});
