import { describe, it, expect } from "vitest";

import {
  listingsArchived,
  paymentApproved,
  paymentRejected,
  subscriptionExpired,
  subscriptionReminder,
} from "@/lib/emails";

const endsAt = new Date("2026-08-02T17:00:00.000Z");

describe("email templates", () => {
  it("paymentApproved mentions the agent, plan and end date", () => {
    const email = paymentApproved("Budi", "Pro", endsAt);
    expect(email.subject).toContain("aktif");
    expect(email.html).toContain("Budi");
    expect(email.html).toContain("Pro");
    expect(email.html).toContain("2026");
  });

  it("paymentRejected mentions the agent and the reason", () => {
    const email = paymentRejected("Budi", "Nominal transfer tidak sesuai");
    expect(email.subject).toContain("ditolak");
    expect(email.html).toContain("Budi");
    expect(email.html).toContain("Nominal transfer tidak sesuai");
  });

  it("paymentRejected escapes HTML in the admin-entered reason", () => {
    const email = paymentRejected("Budi", '<img src=x onerror="x">');
    expect(email.html).not.toContain("<img");
  });

  it("subscriptionReminder mentions days left and the end date", () => {
    const email = subscriptionReminder("Budi", 7, endsAt);
    expect(email.subject).toContain("7 hari");
    expect(email.html).toContain("Budi");
    expect(email.html).toContain("7 hari");
    expect(email.html).toContain("2026");
  });

  it("subscriptionExpired mentions the agent", () => {
    const email = subscriptionExpired("Budi");
    expect(email.subject).toContain("berakhir");
    expect(email.html).toContain("Budi");
  });

  it("listingsArchived mentions the agent", () => {
    const email = listingsArchived("Budi");
    expect(email.html).toContain("Budi");
    expect(email.html).toContain("iklan");
  });
});
