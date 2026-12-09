// Vite loads every key from the repository's .env into each test worker.
// Local demo switches must not redirect unit/integration traffic away from
// MSW handlers or disable the rate-limit behavior under test.
for (const key of [
  "ZERNIO_API_BASE_URL",
  "DEV_CLOUDINARY_MOCK",
  "NEXT_PUBLIC_CLOUDINARY_BASE_URL",
  "CLOUDINARY_DELIVERY_BASE_URL",
  "NEXT_PUBLIC_CLOUDINARY_DELIVERY_BASE_URL",
  "E2E_ZERNIO_MOCK",
  "E2E_FAKE_RENDER",
  "RATE_LIMIT_DISABLED",
]) {
  delete process.env[key];
}
