/**
 * One-off (rerunnable) consolidation of Indonesian administrative regions
 * from emsifa/api-wilayah-indonesia into three committed JSON files:
 *
 *   prisma/data/provinces.json  [{ id, name }]
 *   prisma/data/regencies.json  [{ id, provinceId, name }]
 *   prisma/data/districts.json  [{ id, regencyId, name }]
 *
 * Names stay UPPERCASE as in the source; Title-casing happens at seed time.
 *
 * Usage: npx tsx scripts/vendor-wilayah.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const BASE_URL =
  "https://raw.githubusercontent.com/emsifa/api-wilayah-indonesia/master/static/api";
const OUT_DIR = path.join(__dirname, "..", "prisma", "data");
const CONCURRENCY = 16;

interface SourceProvince {
  id: string;
  name: string;
}

interface SourceRegency {
  id: string;
  province_id: string;
  name: string;
}

interface SourceDistrict {
  id: string;
  regency_id: string;
  name: string;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return (await res.json()) as T;
}

/** Maps `items` through async `fn`, at most CONCURRENCY at a time. */
async function mapConcurrent<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker),
  );
  return results;
}

async function main() {
  const provinces = await fetchJson<SourceProvince[]>(
    `${BASE_URL}/provinces.json`,
  );
  console.log(`Fetched ${provinces.length} provinces`);

  const regencies = (
    await mapConcurrent(provinces, (province) =>
      fetchJson<SourceRegency[]>(`${BASE_URL}/regencies/${province.id}.json`),
    )
  ).flat();
  console.log(`Fetched ${regencies.length} regencies`);

  const districts = (
    await mapConcurrent(regencies, (regency) =>
      fetchJson<SourceDistrict[]>(`${BASE_URL}/districts/${regency.id}.json`),
    )
  ).flat();
  console.log(`Fetched ${districts.length} districts`);

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(
    path.join(OUT_DIR, "provinces.json"),
    JSON.stringify(
      provinces.map(({ id, name }) => ({ id, name })),
      null,
      1,
    ),
  );
  await writeFile(
    path.join(OUT_DIR, "regencies.json"),
    JSON.stringify(
      regencies.map(({ id, province_id, name }) => ({
        id,
        provinceId: province_id,
        name,
      })),
      null,
      1,
    ),
  );
  await writeFile(
    path.join(OUT_DIR, "districts.json"),
    JSON.stringify(
      districts.map(({ id, regency_id, name }) => ({
        id,
        regencyId: regency_id,
        name,
      })),
      null,
      1,
    ),
  );
  console.log(`Wrote provinces/regencies/districts JSON to ${OUT_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
