/**
 * Absolute URL on the public site, e.g. siteUrl("/properti/rumah-abc123").
 * Base comes from NEXT_PUBLIC_APP_URL (no trailing slash enforced).
 */
export function siteUrl(path = ""): string {
  const base = (
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
  ).replace(/\/+$/, "");
  return `${base}${path}`;
}
