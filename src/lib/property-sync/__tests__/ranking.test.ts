import { describe, expect, it } from "vitest";

import {
  compareProperties,
  priorityRank,
  selectWithinQuota,
  type RankableProperty,
} from "@/lib/property-sync/ranking";

function property(
  sourcePropertyId: string,
  overrides: Partial<RankableProperty> = {},
): RankableProperty {
  return {
    sourcePropertyId,
    status: "Published",
    priority: null,
    verifiedAt: null,
    updatedAt: null,
    ...overrides,
  };
}

const ids = (properties: RankableProperty[]) =>
  properties.map((p) => p.sourcePropertyId);

describe("priorityRank", () => {
  it("orders the priorities as the contract specifies", () => {
    const order = [
      "High Priority",
      "Paid Endorse",
      "Medium Priority",
      "Low Priority",
    ].map(priorityRank);
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it("ranks an absent or unknown priority last, never rejecting it", () => {
    // A new priority added in property must not silently drop properties out
    // of the selection here.
    expect(priorityRank(null)).toBe(4);
    expect(priorityRank("Platinum Priority")).toBe(4);
  });
});

describe("compareProperties", () => {
  it("sorts by priority first", () => {
    const sorted = [
      property("a", { priority: "Low Priority" }),
      property("b", { priority: "High Priority" }),
      property("c", { priority: "Medium Priority" }),
    ].sort(compareProperties);
    expect(ids(sorted)).toEqual(["b", "c", "a"]);
  });

  it("breaks a priority tie by newest verifiedAt", () => {
    const sorted = [
      property("old", { verifiedAt: "2026-01-01T00:00:00Z" }),
      property("new", { verifiedAt: "2026-08-01T00:00:00Z" }),
    ].sort(compareProperties);
    expect(ids(sorted)).toEqual(["new", "old"]);
  });

  it("falls to updatedAt when verifiedAt ties", () => {
    const same = "2026-01-01T00:00:00Z";
    const sorted = [
      property("a", { verifiedAt: same, updatedAt: "2026-02-01T00:00:00Z" }),
      property("b", { verifiedAt: same, updatedAt: "2026-03-01T00:00:00Z" }),
    ].sort(compareProperties);
    expect(ids(sorted)).toEqual(["b", "a"]);
  });

  it("falls to the id last, so the order is TOTAL", () => {
    // Without a final tie-breaker, two identical properties would sort by
    // array order — and a re-sync could displace a live listing for no
    // reason.
    const sorted = [property("b"), property("a")].sort(compareProperties);
    expect(ids(sorted)).toEqual(["a", "b"]);
  });

  it("produces the same order regardless of input order", () => {
    const build = () => [
      property("z", { priority: "Medium Priority" }),
      property("a", { priority: "High Priority" }),
      property("m"),
      property("b", { priority: "High Priority" }),
    ];
    const forward = ids([...build()].sort(compareProperties));
    const reversed = ids([...build()].reverse().sort(compareProperties));
    expect(forward).toEqual(reversed);
    expect(forward).toEqual(["a", "b", "z", "m"]);
  });

  it("treats an unparseable date as oldest rather than throwing", () => {
    const sorted = [
      property("bad", { verifiedAt: "not-a-date" }),
      property("good", { verifiedAt: "2026-01-01T00:00:00Z" }),
    ].sort(compareProperties);
    expect(ids(sorted)).toEqual(["good", "bad"]);
  });
});

describe("selectWithinQuota", () => {
  it("keeps the best N and archives the rest", () => {
    const result = selectWithinQuota(
      [
        property("low", { priority: "Low Priority" }),
        property("high", { priority: "High Priority" }),
        property("mid", { priority: "Medium Priority" }),
      ],
      2,
    );
    expect(ids(result.selected)).toEqual(["high", "mid"]);
    expect(ids(result.archived)).toEqual(["low"]);
  });

  it("archives non-Published properties without letting them hold a slot", () => {
    // A Sold property outranking a live one must not keep a slot open.
    const result = selectWithinQuota(
      [
        property("sold", { status: "Sold", priority: "High Priority" }),
        property("live", { priority: "Low Priority" }),
      ],
      1,
    );
    expect(ids(result.selected)).toEqual(["live"]);
    expect(ids(result.archived)).toEqual(["sold"]);
  });

  it.each(["Sold", "Cancel", "Draft"])("archives %s", (status) => {
    const result = selectWithinQuota([property("x", { status })], 10);
    expect(result.selected).toEqual([]);
    expect(ids(result.archived)).toEqual(["x"]);
  });

  it("displaces the lowest-ranked when a higher priority arrives", () => {
    const before = selectWithinQuota([property("a"), property("b")], 2);
    expect(ids(before.selected)).toEqual(["a", "b"]);

    const after = selectWithinQuota(
      [property("a"), property("b"), property("vip", { priority: "High Priority" })],
      2,
    );
    expect(ids(after.selected)).toEqual(["vip", "a"]);
    expect(ids(after.archived)).toEqual(["b"]);
  });

  it("fills the new slots on an upgrade", () => {
    const properties = [property("a"), property("b"), property("c")];
    expect(ids(selectWithinQuota(properties, 1).selected)).toEqual(["a"]);
    expect(ids(selectWithinQuota(properties, 3).selected)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("archives down to the new limit on a downgrade", () => {
    const properties = [property("a"), property("b"), property("c")];
    const result = selectWithinQuota(properties, 1);
    expect(ids(result.selected)).toEqual(["a"]);
    expect(ids(result.archived)).toEqual(["b", "c"]);
  });

  it("selects nothing when the plan allows nothing", () => {
    // An expired or missing plan archives everything rather than defaulting
    // to some allowance.
    const result = selectWithinQuota([property("a"), property("b")], 0);
    expect(result.selected).toEqual([]);
    expect(ids(result.archived)).toEqual(["a", "b"]);
  });

  it("treats a negative limit as zero", () => {
    expect(selectWithinQuota([property("a")], -5).selected).toEqual([]);
  });

  it("handles an empty eligible set", () => {
    expect(selectWithinQuota([], 10)).toEqual({ selected: [], archived: [] });
  });

  it("is stable across repeated runs of identical input", () => {
    // The property that matters most: a daily re-sync of unchanged data must
    // not reshuffle what is live.
    const build = () => [
      property("a", { priority: "High Priority" }),
      property("b", { priority: "High Priority" }),
      property("c"),
    ];
    const first = ids(selectWithinQuota(build(), 2).selected);
    const second = ids(selectWithinQuota(build().reverse(), 2).selected);
    expect(first).toEqual(second);
  });
});
