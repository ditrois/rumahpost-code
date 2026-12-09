import { describe, it, expect } from "vitest";
import bcrypt from "bcryptjs";

// registerAgent hashes with bcryptjs cost 10 and the Credentials provider
// verifies with bcrypt.compare — this covers that round-trip.
describe("password hash round-trip (bcryptjs, cost 10)", () => {
  it("compare returns true for the original password", async () => {
    const hash = await bcrypt.hash("rahasia-super-aman", 10);
    await expect(bcrypt.compare("rahasia-super-aman", hash)).resolves.toBe(
      true,
    );
  });

  it("compare returns false for a wrong password", async () => {
    const hash = await bcrypt.hash("rahasia-super-aman", 10);
    await expect(bcrypt.compare("password-salah", hash)).resolves.toBe(false);
  });
});
