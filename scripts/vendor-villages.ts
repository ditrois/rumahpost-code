/**
 * Fetches Indonesian villages (desa/kelurahan) from emsifa/api-wilayah-indonesia
 * for every district in prisma/data/districts.json and writes:
 *
 *   prisma/data/villages.json  [{ id, districtId, name }]
 *
 * Resilient + incremental: loads any existing villages.json, fetches ONLY the
 * districts not yet covered, retries with backoff (raw.githubusercontent
 * rate-limits under load), and merges. Rerun until "still missing" hits 0.
 *
 * Usage: npx tsx scripts/vendor-villages.ts
 */
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import districts from "../prisma/data/districts.json";

const BASE_URL =
  "https://raw.githubusercontent.com/emsifa/api-wilayah-indonesia/master/static/api";
const OUT_DIR = path.join(__dirname, "..", "prisma", "data");
const OUT_FILE = path.join(OUT_DIR, "villages.json");
const CONCURRENCY = 8;
const MAX_RETRIES = 5;

interface SourceVillage {
  id: string;
  district_id: string;
  name: string;
}
interface Village {
  id: string;
  districtId: string;
  name: string;
}

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(url: string): Promise<SourceVillage[]> {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return []; // district genuinely has no villages file
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as SourceVillage[];
    } catch {
      if (attempt === MAX_RETRIES) throw new Error(`failed ${url}`);
      await sleep(400 * attempt + Math.floor(attempt * 137)); // linear backoff, staggered
    }
  }
  return [];
}

async function mapConcurrent<T, R>(
  items: T[],
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
      if (index % 300 === 0) console.log(`  ...${index}/${items.length}`);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker),
  );
  return results;
}

async function loadExisting(): Promise<Village[]> {
  try {
    return JSON.parse(await readFile(OUT_FILE, "utf8")) as Village[];
  } catch {
    return [];
  }
}

async function main() {
  const existing = await loadExisting();
  const coveredDistricts = new Set(existing.map((v) => v.districtId));
  const missing = districts.filter((d) => !coveredDistricts.has(d.id));
  console.log(
    `Have ${existing.length} villages covering ${coveredDistricts.size} districts; ${missing.length} districts still missing.`,
  );
  if (missing.length === 0) {
    console.log("Nothing to fetch — villages.json is complete.");
    return;
  }

  let failures = 0;
  const fetched = (
    await mapConcurrent(missing, async (district) => {
      try {
        return await fetchWithRetry(`${BASE_URL}/villages/${district.id}.json`);
      } catch {
        failures += 1;
        return [] as SourceVillage[];
      }
    })
  ).flat();

  const merged: Village[] = [
    ...existing,
    ...fetched.map(({ id, district_id, name }) => ({
      id,
      districtId: district_id,
      name,
    })),
  ];
  // De-dupe by id (in case of overlap across runs).
  const byId = new Map(merged.map((v) => [v.id, v]));
  const all = [...byId.values()];

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(OUT_FILE, JSON.stringify(all, null, 1));
  const coveredNow = new Set(all.map((v) => v.districtId)).size;
  console.log(
    `Wrote ${all.length} villages covering ${coveredNow}/${districts.length} districts (${failures} districts still failed this run — rerun to retry).`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
