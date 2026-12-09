/**
 * Captures the PR media set into docs/pr-media/:
 *   - 16 UI screenshots (Bahasa UI, staged demo data, 1440×900)
 *   - 3 flow GIFs (Playwright recordVideo → ffmpeg two-pass palette GIF)
 *   - the sample listing reel video rendered by the REAL pipeline
 *     (renderListingReel / ffmpeg-static) + a short preview GIF
 *
 * Rerunnable documentation tooling — NOT part of any test suite. It boots
 * the production build on its own port with the same env knobs the e2e
 * suite uses (Zernio mock, fake render, rate limit off) and intercepts
 * Cloudinary in every browser context so staged listings show real-looking
 * photos (picsum.photos samples; offline runs fall back to generated
 * gradient placeholders — the flagship video needs https photo URLs, so it
 * is skipped offline).
 *
 * Usage:
 *   npx tsx scripts/capture-pr-media.ts                 # everything
 *   npx tsx scripts/capture-pr-media.ts --skip-build    # reuse .next build
 *   npx tsx scripts/capture-pr-media.ts --only screens,flows,video
 *
 * Staged rows live in the LOCAL dev database only (dev-only demo content;
 * reruns clean up after themselves via upserts + targeted deletes).
 */
import "dotenv/config";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { createCanvas } from "@napi-rs/canvas";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import ffmpegPathImport from "ffmpeg-static";

import { renderListingReel } from "@/lib/video/render-reel";

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------- config

const ROOT = process.cwd();
const PORT = Number(process.env.PR_MEDIA_PORT ?? 4620);
const BASE_URL = `http://localhost:${PORT}`;
const OUT_DIR = path.join(ROOT, "docs", "pr-media");
const TMP_DIR = path.join(os.tmpdir(), "pr-media-capture");
const PHOTO_DIR = path.join(TMP_DIR, "photos");
const VIDEO_TMP_DIR = path.join(TMP_DIR, "videos");
const SAMPLE_COUNT = 8;

const JOBS_SECRET = process.env.JOBS_SECRET ?? "dev-jobs-secret";
const ZERNIO_WEBHOOK_SECRET =
  process.env.ZERNIO_WEBHOOK_SECRET ?? "dev-zernio-webhook-secret";

const SERVER_ENV = {
  ...process.env,
  PORT: String(PORT),
  NEXT_PUBLIC_APP_URL: BASE_URL,
  E2E_ZERNIO_MOCK: "1",
  ZERNIO_API_BASE_URL: `${BASE_URL}/api/zernio-mock`,
  JOBS_SECRET,
  ZERNIO_WEBHOOK_SECRET,
  E2E_FAKE_RENDER: "1",
  RATE_LIMIT_DISABLED: "1",
};

const ffmpegPath = ffmpegPathImport as unknown as string;

// Demo personas (local dev DB only).
const BUDI = {
  name: "Budi Santoso",
  email: "budi.santoso@pr-media.local",
  password: "budi-demo-12345",
  slug: "budi-santoso",
  whatsapp: "081234567890",
  agency: "Santoso Propertindo",
};
const DEWI = {
  name: "Dewi Lestari",
  email: "dewi.lestari@pr-media.local",
  password: "dewi-demo-12345",
  slug: "dewi-lestari",
  whatsapp: "081298765432",
};
const AGUS = {
  name: "Agus Wijaya",
  email: "agus.wijaya@pr-media.local",
  password: "agus-demo-12345",
  slug: "agus-wijaya",
  whatsapp: "081377788899",
};
const RUDI = {
  name: "Rudi Hartono",
  email: "rudi.hartono@pr-media.local",
  password: "rudi-demo-12345",
  slug: "rudi-hartono",
  whatsapp: "081511223344",
};
const SARI = {
  name: "Sari Autopost Demo",
  email: "sari.autopost@pr-media.local",
  password: "sari-demo-12345",
  slug: "sari-autopost-demo",
  whatsapp: "081622334455",
};

// BPS codes seeded from prisma/data.
const JAKSEL = { provinceId: "31", cityId: "3171" };
const BANDUNG = { provinceId: "32", cityId: "3273" };
const DENPASAR = { provinceId: "51", cityId: "5171" };

interface StagedListing {
  slug: string;
  title: string;
  description: string;
  purpose: "JUAL" | "SEWA";
  rentPeriod?: "PER_BULAN" | "PER_TAHUN";
  propertyType: "RUMAH" | "APARTEMEN" | "TANAH" | "RUKO";
  priceIdr: bigint;
  bedrooms?: number;
  bathrooms?: number;
  floors?: number;
  landAreaM2?: number;
  buildingAreaM2?: number;
  certificate?: "SHM" | "HGB";
  address: string;
  provinceId: string;
  cityId: string;
  status: "PUBLISHED" | "DRAFT" | "SOLD";
  photoCount: number;
}

const BUDI_LISTINGS: StagedListing[] = [
  {
    slug: "media-rumah-mewah-kemang",
    title: "Rumah Mewah 2 Lantai dengan Taman Luas di Kemang",
    description:
      "Rumah mewah dua lantai di jantung Kemang, Jakarta Selatan. Taman depan dan belakang luas, carport 3 mobil, ruang keluarga double-height, dapur bersih & kotor. Lingkungan one-gate system dengan keamanan 24 jam, 5 menit ke Kemang Village dan sekolah internasional. Siap huni, sertifikat SHM.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(5_750_000_000),
    bedrooms: 5,
    bathrooms: 4,
    floors: 2,
    landAreaM2: 300,
    buildingAreaM2: 400,
    certificate: "SHM",
    address: "Jl. Kemang Selatan VIII No. 15, Jakarta Selatan",
    ...JAKSEL,
    status: "PUBLISHED",
    photoCount: 5,
  },
  {
    slug: "media-apartemen-scbd-3br",
    title: "Apartemen 3BR Full Furnished View Kota di SCBD",
    description:
      "Unit 3 kamar tidur lantai 32 dengan pemandangan skyline SCBD. Full furnished interior designer, private lift, akses langsung mall dan MRT. Fasilitas kolam renang infinity, gym, dan sky lounge.",
    purpose: "JUAL",
    propertyType: "APARTEMEN",
    priceIdr: BigInt(3_200_000_000),
    bedrooms: 3,
    bathrooms: 2,
    floors: 1,
    buildingAreaM2: 128,
    certificate: "HGB",
    address: "Jl. Jend. Sudirman Kav. 52-53, Jakarta Selatan",
    ...JAKSEL,
    status: "PUBLISHED",
    photoCount: 4,
  },
  {
    slug: "media-villa-dago-sewa",
    title: "Villa Asri View Lembah di Dago Pakar (Sewa Tahunan)",
    description:
      "Villa asri dengan view lembah Dago Pakar, udara sejuk khas Bandung utara. 4 kamar tidur, taman luas, gazebo, dan carport 2 mobil. Cocok untuk keluarga atau guest house. Minimal sewa 1 tahun.",
    purpose: "SEWA",
    rentPeriod: "PER_TAHUN",
    propertyType: "RUMAH",
    priceIdr: BigInt(95_000_000),
    bedrooms: 4,
    bathrooms: 3,
    floors: 2,
    landAreaM2: 400,
    buildingAreaM2: 280,
    address: "Jl. Dago Pakar Raya No. 8, Bandung",
    ...BANDUNG,
    status: "PUBLISHED",
    photoCount: 4,
  },
  {
    slug: "media-tanah-sanur-kavling",
    title: "Tanah Kavling Strategis 450 m² dekat Pantai Sanur",
    description:
      "Tanah kavling siap bangun di kawasan premium Sanur, 700 meter dari pantai. Lebar muka 15 meter, akses jalan aspal 2 mobil, listrik dan PDAM tersedia. Cocok untuk villa atau guest house. SHM pecah per kavling.",
    purpose: "JUAL",
    propertyType: "TANAH",
    priceIdr: BigInt(1_850_000_000),
    landAreaM2: 450,
    certificate: "SHM",
    address: "Jl. Danau Tamblingan, Sanur, Denpasar",
    ...DENPASAR,
    status: "PUBLISHED",
    photoCount: 3,
  },
  {
    slug: "media-rumah-buah-batu",
    title: "Rumah Minimalis Modern Siap Huni di Buah Batu",
    description:
      "Rumah minimalis modern dalam cluster di Buah Batu, Bandung. 3 kamar tidur, ruang kerja, smart door lock, dan solar water heater. 5 menit ke gerbang tol Buah Batu.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(1_450_000_000),
    bedrooms: 3,
    bathrooms: 2,
    floors: 2,
    landAreaM2: 120,
    buildingAreaM2: 150,
    certificate: "SHM",
    address: "Jl. Terusan Buah Batu No. 21, Bandung",
    ...BANDUNG,
    status: "PUBLISHED",
    photoCount: 4,
  },
  {
    slug: "media-apartemen-blok-m-studio",
    title: "Apartemen Studio Furnished 5 Menit ke MRT Blok M",
    description:
      "Studio full furnished siap huni, 5 menit jalan kaki ke MRT Blok M. Termasuk service charge, akses kolam renang dan coworking space. Cocok untuk profesional muda.",
    purpose: "SEWA",
    rentPeriod: "PER_BULAN",
    propertyType: "APARTEMEN",
    priceIdr: BigInt(6_500_000),
    bedrooms: 1,
    bathrooms: 1,
    buildingAreaM2: 33,
    address: "Jl. Melawai Raya No. 189, Jakarta Selatan",
    ...JAKSEL,
    status: "PUBLISHED",
    photoCount: 3,
  },
  {
    slug: "media-rumah-renon-kolam",
    title: "Rumah Bali Modern dengan Kolam Renang di Renon",
    description:
      "Rumah gaya Bali modern dengan kolam renang pribadi di kawasan elit Renon, Denpasar. 4 kamar tidur semuanya en-suite, taman tropis, dan pendopo. Dekat pusat pemerintahan dan lapangan Renon.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(4_900_000_000),
    bedrooms: 4,
    bathrooms: 4,
    floors: 2,
    landAreaM2: 350,
    buildingAreaM2: 320,
    certificate: "SHM",
    address: "Jl. Tukad Badung No. 77, Renon, Denpasar",
    ...DENPASAR,
    status: "PUBLISHED",
    photoCount: 5,
  },
  {
    slug: "media-ruko-panglima-polim",
    title: "Ruko 3 Lantai Bekas Kantor di Panglima Polim",
    description:
      "Ruko 3 lantai bekas kantor arsitek di jalan utama Panglima Polim. Parkir depan 4 mobil, listrik 16.500 VA, bebas banjir.",
    purpose: "JUAL",
    propertyType: "RUKO",
    priceIdr: BigInt(7_200_000_000),
    bathrooms: 3,
    floors: 3,
    landAreaM2: 110,
    buildingAreaM2: 300,
    certificate: "HGB",
    address: "Jl. Panglima Polim Raya No. 5, Jakarta Selatan",
    ...JAKSEL,
    status: "DRAFT",
    photoCount: 3,
  },
  {
    slug: "media-rumah-antapani-hook",
    title: "Rumah Hook Strategis di Antapani Bandung",
    description:
      "Rumah hook dua muka di Antapani, dekat pasar modern dan sekolah favorit. Sudah renovasi atap dan dapur.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(1_100_000_000),
    bedrooms: 3,
    bathrooms: 2,
    floors: 1,
    landAreaM2: 140,
    buildingAreaM2: 110,
    certificate: "SHM",
    address: "Jl. Purwakarta No. 88, Antapani, Bandung",
    ...BANDUNG,
    status: "SOLD",
    photoCount: 3,
  },
];

// ---------------------------------------------------------------- helpers

function log(message: string) {
  console.log(`[pr-media] ${message}`);
}

async function fileSizeKb(filePath: string): Promise<number> {
  return Math.round((await stat(filePath)).size / 1024);
}

/** djb2 — deterministic sample-photo pick for a Cloudinary URL. */
function hashString(value: string): number {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 33) ^ value.charCodeAt(i);
  }
  return Math.abs(hash);
}

async function runFfmpeg(args: string[]) {
  await execFileAsync(ffmpegPath, args, {
    maxBuffer: 64 * 1024 * 1024,
    timeout: 10 * 60 * 1000,
  });
}

// ------------------------------------------------------- sample media prep

/** Gradient + label placeholder when picsum.photos is unreachable. */
function placeholderPhoto(index: number): Buffer {
  const canvas = createCanvas(1200, 900);
  const ctx = canvas.getContext("2d");
  const palette = [
    ["#0f766e", "#99f6e4"],
    ["#7c2d12", "#fed7aa"],
    ["#1e3a8a", "#bfdbfe"],
    ["#581c87", "#e9d5ff"],
    ["#14532d", "#bbf7d0"],
    ["#7f1d1d", "#fecaca"],
    ["#334155", "#e2e8f0"],
    ["#713f12", "#fef08a"],
  ] as const;
  const [from, to] = palette[index % palette.length];
  const gradient = ctx.createLinearGradient(0, 0, 1200, 900);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1200, 900);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "bold 72px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`Foto Properti ${index + 1}`, 600, 460);
  return canvas.toBuffer("image/jpeg", 85);
}

/** QR-looking placeholder for the QRIS payment card. */
function fakeQrisPng(): Buffer {
  const size = 480;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  const modules = 29;
  const cell = 14;
  const offset = (size - modules * cell) / 2;
  // Deterministic pseudo-random module fill.
  let seed = 42;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  ctx.fillStyle = "#111111";
  for (let y = 0; y < modules; y++) {
    for (let x = 0; x < modules; x++) {
      if (next() < 0.45) {
        ctx.fillRect(offset + x * cell, offset + y * cell, cell - 1, cell - 1);
      }
    }
  }
  // Position markers.
  for (const [mx, my] of [
    [0, 0],
    [modules - 7, 0],
    [0, modules - 7],
  ] as const) {
    const px = offset + mx * cell;
    const py = offset + my * cell;
    ctx.fillStyle = "#111111";
    ctx.fillRect(px, py, 7 * cell, 7 * cell);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(px + cell, py + cell, 5 * cell, 5 * cell);
    ctx.fillStyle = "#111111";
    ctx.fillRect(px + 2 * cell, py + 2 * cell, 3 * cell, 3 * cell);
  }
  ctx.fillStyle = "#111111";
  ctx.font = "bold 22px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("QRIS — PT Properti Indonesia", size / 2, size - 12);
  return canvas.toBuffer("image/png");
}

/** m-banking style transfer receipt for payment-proof thumbnails. */
function fakeProofJpg(): Buffer {
  const canvas = createCanvas(600, 800);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, 600, 800);
  ctx.fillStyle = "#1d4ed8";
  ctx.fillRect(0, 0, 600, 120);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 34px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("m-Banking", 300, 55);
  ctx.font = "24px sans-serif";
  ctx.fillText("Transfer Berhasil", 300, 95);
  ctx.fillStyle = "#16a34a";
  ctx.beginPath();
  ctx.arc(300, 210, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(272, 212);
  ctx.lineTo(294, 236);
  ctx.lineTo(332, 186);
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 44px sans-serif";
  ctx.fillText("Rp 149.347", 300, 340);
  ctx.font = "22px sans-serif";
  ctx.fillStyle = "#475569";
  const lines = [
    ["Penerima", "PT Properti Indonesia"],
    ["Bank tujuan", "BCA — 1234567890"],
    ["Berita", "Langganan PropertiKu"],
    ["Tanggal", "02 Jul 2026 14:32 WIB"],
    ["No. referensi", "20260702143212345"],
  ] as const;
  lines.forEach(([label, value], i) => {
    const y = 430 + i * 62;
    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(label, 60, y);
    ctx.textAlign = "right";
    ctx.fillStyle = "#0f172a";
    ctx.fillText(value, 540, y);
  });
  return canvas.toBuffer("image/jpeg", 90);
}

/** Initials avatar for agent profile photos. */
function fakeAvatarJpg(initials: string, background: string): Buffer {
  const canvas = createCanvas(400, 400);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 400, 400);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 160px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(initials, 200, 215);
  return canvas.toBuffer("image/jpeg", 90);
}

interface SampleMedia {
  /** Local JPEG paths, index-addressable via hash. */
  photoFiles: string[];
  /** https URLs for the flagship render (empty when offline). */
  photoUrls: string[];
  qrisFile: string;
  proofFile: string;
  avatarFiles: string[];
}

async function prepareSampleMedia(): Promise<SampleMedia> {
  await mkdir(PHOTO_DIR, { recursive: true });
  const photoFiles: string[] = [];
  const photoUrls: string[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const url = `https://picsum.photos/seed/prop${i + 1}/1200/900`;
    const file = path.join(PHOTO_DIR, `prop${i + 1}.jpg`);
    try {
      const response = await fetch(url, { redirect: "follow" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await writeFile(file, Buffer.from(await response.arrayBuffer()));
      photoUrls.push(url);
      log(`fetched sample photo ${i + 1}/${SAMPLE_COUNT}`);
    } catch (error) {
      log(`picsum unreachable (${String(error)}) — generating placeholder ${i + 1}`);
      await writeFile(file, placeholderPhoto(i));
    }
    photoFiles.push(file);
  }

  const qrisFile = path.join(PHOTO_DIR, "qris.png");
  await writeFile(qrisFile, fakeQrisPng());
  const proofFile = path.join(PHOTO_DIR, "proof.jpg");
  await writeFile(proofFile, fakeProofJpg());
  const avatarFiles = [
    path.join(PHOTO_DIR, "avatar-1.jpg"),
    path.join(PHOTO_DIR, "avatar-2.jpg"),
  ];
  await writeFile(avatarFiles[0], fakeAvatarJpg("BS", "#0e7490"));
  await writeFile(avatarFiles[1], fakeAvatarJpg("DL", "#9d174d"));
  return { photoFiles, photoUrls, qrisFile, proofFile, avatarFiles };
}

// --------------------------------------------------------------- staging

async function stageData(prisma: PrismaClient) {
  log("staging demo data…");
  // Base seed (admin, plans, wilayah, app settings) + demo agent listings.
  await execFileAsync("npx", ["prisma", "db", "seed"], { cwd: ROOT });
  await execFileAsync("npx", ["tsx", "prisma/seed-demo.ts"], { cwd: ROOT });

  // Sweep e2e leftovers and previous runs of this script; keeps the public
  // pages free of "Agen Iklan 1750…" test listings.
  await prisma.user.deleteMany({
    where: {
      OR: [
        { email: { endsWith: "@example.com" } },
        { email: { endsWith: "@pr-media.local" } },
      ],
    },
  });

  const plans = await prisma.subscriptionPlan.findMany();
  const planByCode = new Map(plans.map((plan) => [plan.code, plan]));
  const pro = planByCode.get("pro");
  const basic = planByCode.get("basic");
  const premium = planByCode.get("premium");
  if (!pro || !basic || !premium) throw new Error("Plans missing — run the base seed");

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  async function createAgent(
    persona: { name: string; email: string; password: string; slug: string; whatsapp: string },
    extras: { agencyName?: string; bio?: string; photoUrl?: string } = {},
  ) {
    const passwordHash = await bcrypt.hash(persona.password, 10);
    const user = await prisma.user.create({
      data: {
        name: persona.name,
        email: persona.email,
        role: "AGENT",
        passwordHash,
        agentProfile: {
          create: {
            slug: persona.slug,
            whatsappPhone: persona.whatsapp,
            ...extras,
          },
        },
      },
    });
    return user;
  }

  // --- Budi: the showcase agent -----------------------------------------
  const budi = await createAgent(BUDI, {
    agencyName: BUDI.agency,
    bio: "Spesialis properti Jakarta Selatan, Bandung, dan Bali selama 12 tahun. Fokus pada rumah keluarga dan properti investasi dengan legalitas aman.",
    photoUrl: "https://res.cloudinary.com/test-cloud/image/upload/agents/avatar-1.jpg",
  });
  await prisma.agentProfile.update({
    where: { userId: budi.id },
    data: { zernioProfileId: "zp-media-budi" },
  });
  await prisma.subscription.create({
    data: {
      agentId: budi.id,
      planId: pro.id,
      status: "ACTIVE",
      startsAt: new Date(now - 5 * day),
      endsAt: new Date(now + 25 * day),
    },
  });

  const socialAccounts = new Map<string, { id: string }>();
  const channels = [
    { platform: "INSTAGRAM", displayName: "budi.santoso.property" },
    { platform: "FACEBOOK", displayName: "Santoso Propertindo" },
    { platform: "TIKTOK", displayName: "@santosoproperty" },
    { platform: "TWITTER", displayName: "@budisantoso_id" },
  ] as const;
  for (const channel of channels) {
    const account = await prisma.socialAccount.create({
      data: {
        agentId: budi.id,
        zernioAccountId: `zacc-${channel.platform.toLowerCase()}-zp-media-budi`,
        platform: channel.platform,
        displayName: channel.displayName,
        status: "CONNECTED",
        connectedAt: new Date(now - 4 * day),
      },
    });
    socialAccounts.set(channel.platform, account);
  }

  const listingIdBySlug = new Map<string, string>();
  for (const [index, item] of BUDI_LISTINGS.entries()) {
    const { photoCount, status, slug, ...fields } = item;
    const listing = await prisma.listing.create({
      data: {
        ...fields,
        slug,
        agentId: budi.id,
        status: status === "SOLD" ? "SOLD" : status,
        publishedAt:
          status === "DRAFT" ? null : new Date(now - (index + 1) * 5 * 60 * 60 * 1000),
        photos: {
          create: Array.from({ length: photoCount }, (_, i) => ({
            cloudinaryPublicId: `listings/media/${slug}/foto-${i + 1}`,
            secureUrl: `https://res.cloudinary.com/test-cloud/image/upload/listings/media/${slug}/foto-${i + 1}.jpg`,
            width: 1200,
            height: 900,
            sortOrder: i,
            isCover: i === 0,
          })),
        },
      },
    });
    listingIdBySlug.set(slug, listing.id);
  }

  // Give the seeded demo agent's (photo-less) listings photos too, so the
  // homepage and browse grids look fully populated.
  const demoListings = await prisma.listing.findMany({
    where: { agent: { email: "demo.agen@propertiku.local" }, photos: { none: {} } },
    select: { id: true, slug: true },
  });
  for (const listing of demoListings) {
    await prisma.listingPhoto.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        listingId: listing.id,
        cloudinaryPublicId: `listings/media/${listing.slug}/foto-${i + 1}`,
        secureUrl: `https://res.cloudinary.com/test-cloud/image/upload/listings/media/${listing.slug}/foto-${i + 1}.jpg`,
        width: 1200,
        height: 900,
        sortOrder: i,
        isCover: i === 0,
      })),
    });
  }

  // --- Autopost history for /dashboard/posting ---------------------------
  const kemangId = listingIdBySlug.get("media-rumah-mewah-kemang")!;
  const dagoId = listingIdBySlug.get("media-villa-dago-sewa")!;
  await prisma.autopostJob.create({
    data: {
      listingId: kemangId,
      agentId: budi.id,
      trigger: "PUBLISH",
      status: "PARTIAL",
      attemptCount: 1,
      completedAt: new Date(now - 2 * 60 * 60 * 1000),
      createdAt: new Date(now - 2.2 * 60 * 60 * 1000),
      attempts: {
        create: [
          {
            socialAccountId: socialAccounts.get("INSTAGRAM")!.id,
            captionText: "Rumah Mewah 2 Lantai dengan Taman Luas di Kemang",
            status: "POSTED",
            platformPostUrl: "https://instagram.com/p/pr-media-demo",
            postedAt: new Date(now - 2 * 60 * 60 * 1000),
          },
          {
            socialAccountId: socialAccounts.get("FACEBOOK")!.id,
            captionText: "Rumah Mewah 2 Lantai dengan Taman Luas di Kemang",
            status: "SENT",
          },
          {
            socialAccountId: socialAccounts.get("TIKTOK")!.id,
            captionText: "Rumah Mewah 2 Lantai dengan Taman Luas di Kemang",
            status: "FAILED",
            errorMessage: "Video processing failed on TikTok",
          },
          {
            socialAccountId: socialAccounts.get("TWITTER")!.id,
            captionText: "Rumah Mewah 2 Lantai dengan Taman Luas di Kemang",
            status: "SKIPPED",
            skipReason: "CHANNEL_DISCONNECTED",
          },
        ],
      },
    },
  });
  await prisma.autopostJob.create({
    data: {
      listingId: dagoId,
      agentId: budi.id,
      trigger: "MANUAL",
      status: "COMPLETED",
      attemptCount: 1,
      completedAt: new Date(now - 26 * 60 * 60 * 1000),
      createdAt: new Date(now - 26.5 * 60 * 60 * 1000),
      attempts: {
        create: ["INSTAGRAM", "FACEBOOK", "TIKTOK", "TWITTER"].map((platform) => ({
          socialAccountId: socialAccounts.get(platform)!.id,
          captionText: "Villa Asri View Lembah di Dago Pakar (Sewa Tahunan)",
          status: "POSTED" as const,
          platformPostUrl: `https://${platform.toLowerCase()}.example/pr-media-demo`,
          postedAt: new Date(now - 26 * 60 * 60 * 1000),
        })),
      },
    },
  });

  // --- Dewi & Rudi: payments waiting in the admin queue -------------------
  async function createPendingPayment(
    persona: { name: string; email: string; password: string; slug: string; whatsapp: string },
    plan: { id: string; priceIdr: number },
    uniqueCode: number,
    withProof: boolean,
  ) {
    const user = await createAgent(persona);
    const subscription = await prisma.subscription.create({
      data: { agentId: user.id, planId: plan.id, status: "PENDING_PAYMENT" },
    });
    await prisma.payment.create({
      data: {
        subscriptionId: subscription.id,
        agentId: user.id,
        amountIdr: plan.priceIdr + uniqueCode,
        uniqueCode,
        method: "BANK_TRANSFER",
        status: withProof ? "UNDER_REVIEW" : "AWAITING_PROOF",
        proofPublicId: withProof
          ? `payment-proofs/${user.id}/bukti-transfer-demo`
          : null,
        proofUploadedAt: withProof ? new Date(now - 3 * 60 * 60 * 1000) : null,
      },
    });
    return user;
  }
  await createPendingPayment(DEWI, basic, 347, true);
  await createPendingPayment(RUDI, premium, 128, true);
  await createPendingPayment(AGUS, pro, 521, false);

  // --- Sari: pre-subscribed agent for the autopost flow -------------------
  const sari = await createAgent(SARI);
  await prisma.subscription.create({
    data: {
      agentId: sari.id,
      planId: pro.id,
      status: "ACTIVE",
      startsAt: new Date(now),
      endsAt: new Date(now + 30 * day),
    },
  });

  // QRIS card on the payment instructions (intercepted in the browser).
  await prisma.appSetting.upsert({
    where: { key: "qris_image_url" },
    update: {
      value: "https://res.cloudinary.com/test-cloud/image/upload/settings/qris-demo.png",
    },
    create: {
      key: "qris_image_url",
      value: "https://res.cloudinary.com/test-cloud/image/upload/settings/qris-demo.png",
    },
  });

  log("demo data staged");
}

// ------------------------------------------------------------- app server

async function buildApp() {
  log("building production bundle (2-3 min)…");
  await new Promise<void>((resolve, reject) => {
    const child = spawn("npm", ["run", "build"], {
      cwd: ROOT,
      env: SERVER_ENV,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`build exited with ${code}`)),
    );
  });
}

async function startApp(): Promise<ChildProcess> {
  log(`starting app on :${PORT}…`);
  const child = spawn("npm", ["run", "start"], {
    cwd: ROOT,
    env: SERVER_ENV,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  child.stdout?.on("data", () => {});
  child.stderr?.on("data", (chunk: Buffer) => process.stderr.write(chunk));
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      const response = await fetch(BASE_URL, { redirect: "manual" });
      if (response.status < 500) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error("app did not become ready");
    await new Promise((r) => setTimeout(r, 1000));
  }
  log("app is ready");
  return child;
}

function stopApp(child: ChildProcess | null) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
}

// --------------------------------------------------- browser context setup

let uploadCounter = 0;

/**
 * Serves every res.cloudinary.com request from the local sample set — the
 * pick is a deterministic hash of the publicId, so the same photo appears
 * for every transform of the same asset — and fakes api.cloudinary.com
 * uploads exactly like the e2e helpers do.
 */
async function interceptCloudinary(context: BrowserContext, media: SampleMedia) {
  await context.route("**://res.cloudinary.com/**", async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    let file: string;
    let contentType = "image/jpeg";
    if (pathname.includes("qris")) {
      file = media.qrisFile;
      contentType = "image/png";
    } else if (pathname.includes("payment-proofs") || pathname.includes("/authenticated/")) {
      file = media.proofFile;
    } else if (pathname.includes("/agents/")) {
      const index = pathname.includes("avatar-2") ? 1 : 0;
      file = media.avatarFiles[index];
    } else {
      // Hash the asset id (last two segments) so card + gallery transforms
      // of one photo resolve to the same sample image.
      const key = pathname.split("/").slice(-2).join("/");
      file = media.photoFiles[hashString(key) % media.photoFiles.length];
    }
    await route.fulfill({ status: 200, contentType, body: await readFile(file) });
  });

  await context.route("**://api.cloudinary.com/**", async (route) => {
    uploadCounter += 1;
    const body = route.request().postDataBuffer()?.toString("utf-8") ?? "";
    const folder =
      body.match(/name="folder"\r?\n\r?\n([^\r\n]+)/)?.[1] ?? "listings/media";
    const publicId = `${folder}/fake-${Date.now()}-${uploadCounter}`;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        public_id: publicId,
        secure_url: `https://res.cloudinary.com/test-cloud/image/upload/${publicId}.jpg`,
        width: 1200,
        height: 900,
      }),
    });
  });
}

interface ContextOptions {
  recordVideo?: boolean;
  storageState?: string;
}

async function newContext(
  browser: Browser,
  media: SampleMedia,
  options: ContextOptions = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    storageState: options.storageState,
    recordVideo: options.recordVideo
      ? { dir: VIDEO_TMP_DIR, size: { width: 1440, height: 900 } }
      : undefined,
  });
  await interceptCloudinary(context, media);
  const page = await context.newPage();
  return { context, page };
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/masuk");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL("**/dashboard");
}

async function settle(page: Page, ms = 700) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(ms);
}

async function selectComboOption(page: Page, label: string | RegExp, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

// ------------------------------------------------------------- screenshots

type ShotType = "png" | "jpeg";

async function shot(
  page: Page,
  name: string,
  { fullPage = false, type = "png" as ShotType } = {},
) {
  const file = path.join(OUT_DIR, `${name}.${type === "jpeg" ? "jpg" : "png"}`);
  await settle(page);
  await page.screenshot({
    path: file,
    fullPage,
    type,
    ...(type === "jpeg" ? { quality: 80 } : {}),
  });
  log(`screenshot ${path.basename(file)} (${await fileSizeKb(file)} KB)`);
}

async function captureScreenshots(browser: Browser, media: SampleMedia) {
  log("capturing screenshots…");

  // --- Public pages (anonymous) ------------------------------------------
  {
    const { context, page } = await newContext(browser, media);
    await page.goto("/");
    await shot(page, "01-homepage", { fullPage: true, type: "jpeg" });

    await page.goto("/jual/rumah/kota-jakarta-selatan?harga-min=1000000000&kamar=3");
    await shot(page, "02-browse-filters", { fullPage: true, type: "jpeg" });

    await page.goto("/properti/media-rumah-mewah-kemang");
    await shot(page, "03-listing-detail", { fullPage: true, type: "jpeg" });

    await page.goto(`/agen/${BUDI.slug}`);
    await shot(page, "04-agent-profile", { fullPage: true, type: "jpeg" });

    await page.goto("/cari?q=rumah&tujuan=jual&urutkan=harga-terendah");
    await shot(page, "05-cari", { fullPage: true, type: "jpeg" });

    await page.goto("/daftar");
    await shot(page, "06-daftar");

    await page.goto("/masuk");
    await shot(page, "07-masuk");

    await page.goto("/properti/link-tidak-ditemukan");
    await shot(page, "15-not-found");
    await context.close();
  }

  // --- Agent dashboard (Budi) --------------------------------------------
  {
    const { context, page } = await newContext(browser, media);
    await login(page, BUDI.email, BUDI.password);

    await page.goto("/dashboard/iklan");
    await shot(page, "08-dashboard-iklan", { fullPage: true, type: "jpeg" });

    await page.goto("/dashboard/iklan/baru");
    await page.getByLabel("Judul").fill("Rumah Modern Tropis dekat MRT Fatmawati");
    await page
      .getByLabel("Deskripsi")
      .fill(
        "Rumah modern tropis dengan void dan taman kering di Cilandak. Tiga kamar tidur, ruang kerja terpisah, dan rooftop garden. Lima menit ke MRT Fatmawati, bebas banjir, lingkungan tenang.",
      );
    await selectComboOption(page, "Tipe Properti", "Rumah");
    await page.getByLabel(/^Harga/).fill("3750000000");
    await page.getByLabel("Kamar Tidur").fill("3");
    await page.getByLabel("Kamar Mandi").fill("3");
    await page.getByLabel("Jumlah Lantai").fill("2");
    await page.getByLabel(/Luas Tanah/).fill("220");
    await page.getByLabel(/Luas Bangunan/).fill("260");
    await selectComboOption(page, "Provinsi", "DKI Jakarta");
    await selectComboOption(page, "Kota/Kabupaten", "Kota Jakarta Selatan");
    await page.getByLabel("Alamat").fill("Jl. Cilandak Tengah III No. 9, Jakarta Selatan");
    const photoBuffers = await Promise.all(
      media.photoFiles.slice(0, 4).map(async (file, i) => ({
        name: `foto-${i + 1}.jpg`,
        mimeType: "image/jpeg",
        buffer: await readFile(file),
      })),
    );
    await page.locator('input[type="file"]').setInputFiles(photoBuffers);
    await page.getByAltText("Foto 4").waitFor();
    await shot(page, "09-form-iklan-baru", { fullPage: true, type: "jpeg" });

    await page.goto("/dashboard/sosial");
    await shot(page, "11-sosial", { fullPage: true });

    await page.goto("/dashboard/posting");
    await shot(page, "12-posting-history", { fullPage: true, type: "jpeg" });
    await context.close();
  }

  // --- Payment instructions (Agus, awaiting proof) -------------------------
  {
    const { context, page } = await newContext(browser, media);
    await login(page, AGUS.email, AGUS.password);
    await page.goto("/dashboard/langganan");
    await shot(page, "10-langganan", { fullPage: true });
    await context.close();
  }

  // --- Admin ----------------------------------------------------------------
  {
    const { context, page } = await newContext(browser, media);
    await login(page, "admin@propertiku.local", "admin12345");

    await page.goto("/admin/pembayaran");
    await shot(page, "13-admin-pembayaran", { fullPage: true, type: "jpeg" });

    await page.goto("/admin/pengaturan");
    await shot(page, "14-admin-pengaturan", { fullPage: true });

    // Reject Dewi's proof through the real admin UI for shot 16.
    await page.goto("/admin/pembayaran");
    const dewiRow = page.getByRole("row").filter({ hasText: DEWI.name });
    await dewiRow.getByRole("button", { name: "Tolak" }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("Alasan penolakan")
      .fill("Nominal transfer tidak sesuai kode unik. Mohon transfer ulang dengan jumlah persis.");
    await dialog.getByRole("button", { name: "Tolak Pembayaran" }).click();
    await dialog.waitFor({ state: "detached" });
    await context.close();
  }

  // --- Rejected payment as seen by the agent (Dewi) -------------------------
  {
    const { context, page } = await newContext(browser, media);
    await login(page, DEWI.email, DEWI.password);
    await page.goto("/dashboard/langganan");
    await page.getByText("Bukti pembayaran ditolak", { exact: false }).waitFor();
    await shot(page, "16-langganan-rejected", { fullPage: true });
    await context.close();
  }

  log("screenshots done");
}

// ------------------------------------------------------------------ flows

/** Concats webm segments, speeds them up and renders an optimized GIF. */
async function webmsToGif(
  segments: string[],
  outFile: string,
  { speed = 1.6, maxBytes = 4 * 1024 * 1024 } = {},
) {
  const intermediate = path.join(VIDEO_TMP_DIR, `${path.basename(outFile)}.mp4`);
  const inputs = segments.flatMap((file) => ["-i", file]);
  const filters = segments
    .map((_, i) => `[${i}:v]setpts=PTS/${speed},fps=24,scale=1440:900[v${i}]`)
    .join(";");
  const concat = segments.map((_, i) => `[v${i}]`).join("");
  await runFfmpeg([
    "-y",
    ...inputs,
    "-filter_complex",
    `${filters};${concat}concat=n=${segments.length}:v=1:a=0[v]`,
    "-map",
    "[v]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-an",
    intermediate,
  ]);

  // Two-pass palette GIF; step quality down until the size budget holds.
  const attempts: { fps: number; width: number }[] = [
    { fps: 8, width: 900 },
    { fps: 7, width: 800 },
    { fps: 6, width: 720 },
    { fps: 5, width: 640 },
  ];
  for (const { fps, width } of attempts) {
    const palette = path.join(VIDEO_TMP_DIR, "palette.png");
    const scale = `fps=${fps},scale=${width}:-1:flags=lanczos`;
    await runFfmpeg([
      "-y",
      "-i",
      intermediate,
      "-vf",
      `${scale},palettegen=stats_mode=diff`,
      palette,
    ]);
    await runFfmpeg([
      "-y",
      "-i",
      intermediate,
      "-i",
      palette,
      "-lavfi",
      `${scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
      outFile,
    ]);
    const size = (await stat(outFile)).size;
    log(`gif ${path.basename(outFile)} @${fps}fps/${width}px → ${Math.round(size / 1024)} KB`);
    if (size <= maxBytes) return;
  }
  log(`WARNING: ${path.basename(outFile)} still above budget after retries`);
}

async function closeAndCollectVideo(context: BrowserContext, page: Page): Promise<string> {
  const video = page.video();
  if (!video) throw new Error("recordVideo was not enabled on this context");
  await context.close(); // flushes the webm
  return video.path();
}

async function captureBuyerFlow(browser: Browser, media: SampleMedia) {
  log("recording flow-buyer…");
  const { context, page } = await newContext(browser, media, { recordVideo: true });
  await page.goto("/");
  await settle(page, 1200);
  await page.getByLabel("Dijual").check();
  await page.waitForTimeout(500);
  await page.selectOption("#cari-tipe", "rumah");
  await page.waitForTimeout(500);
  await page.selectOption("#cari-kota", "kota-jakarta-selatan");
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "Cari" }).click();
  await page.waitForURL("**/jual/rumah/kota-jakarta-selatan");
  await settle(page, 1200);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(1000);
  await page.getByRole("link", { name: /Rumah Mewah 2 Lantai/ }).first().click();
  await page.waitForURL("**/properti/**");
  await settle(page, 1200);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(1000);
  await page.mouse.wheel(0, -700);
  await page.waitForTimeout(600);
  const waButton = page.getByRole("link", { name: /Hubungi via WhatsApp/ }).first();
  await waButton.scrollIntoViewIfNeeded();
  await waButton.hover();
  await page.waitForTimeout(1800);
  const webm = await closeAndCollectVideo(context, page);
  await webmsToGif([webm], path.join(OUT_DIR, "flow-buyer.gif"), { speed: 1.4 });
}

async function captureAgentPaidLoopFlow(browser: Browser, media: SampleMedia) {
  log("recording flow-agent-paid-loop…");
  const suffix = Date.now();
  const agentName = "Andi Prakoso";
  const agentEmail = `andi.prakoso.${suffix}@pr-media.local`;
  const proofBuffer = await readFile(media.proofFile);
  const storageStateFile = path.join(TMP_DIR, "agent-loop-state.json");

  // Segment A: register → pick Pro → payment instructions → upload proof.
  const a = await newContext(browser, media, { recordVideo: true });
  await a.page.goto("/daftar");
  await settle(a.page, 800);
  await a.page.getByLabel("Nama", { exact: true }).fill(agentName);
  await a.page.getByLabel("Email").fill(agentEmail);
  await a.page.getByLabel("Nomor WhatsApp").fill("0812-9988-7766");
  await a.page.getByLabel("Password").fill("rahasia-aman-123");
  await a.page.waitForTimeout(400);
  await a.page.getByRole("button", { name: "Daftar" }).click();
  await a.page.waitForURL("**/dashboard");
  await settle(a.page, 1000);
  await a.page.getByRole("link", { name: "Langganan" }).click();
  await a.page.waitForURL("**/dashboard/langganan");
  await settle(a.page, 1000);
  await a.page
    .locator('[data-slot="card"]', { hasText: "Pro" })
    .filter({ has: a.page.getByRole("button", { name: "Pilih Paket" }) })
    .getByRole("button", { name: "Pilih Paket" })
    .click();
  await a.page.getByText("Pembayaran Paket Pro").waitFor();
  await settle(a.page, 1500);
  await a.page
    .getByLabel("Pilih bukti pembayaran")
    .setInputFiles([{ name: "bukti.jpg", mimeType: "image/jpeg", buffer: proofBuffer }]);
  await a.page.waitForTimeout(600);
  await a.page.getByRole("button", { name: "Kirim Bukti Pembayaran" }).click();
  await a.page.getByTestId("pending-payment-status").waitFor();
  await a.page.waitForTimeout(1200);
  await a.context.storageState({ path: storageStateFile });
  const webmA = await closeAndCollectVideo(a.context, a.page);

  // Segment B: admin approves the payment.
  const b = await newContext(browser, media, { recordVideo: true });
  await login(b.page, "admin@propertiku.local", "admin12345");
  await b.page.goto("/admin/pembayaran");
  await settle(b.page, 1000);
  const row = b.page.getByRole("row").filter({ hasText: agentName });
  await row.getByRole("button", { name: "Setujui" }).click();
  await row.waitFor({ state: "detached" });
  await b.page.waitForTimeout(1200);
  const webmB = await closeAndCollectVideo(b.context, b.page);

  // Segment C: back as the agent — subscription is active.
  const c = await newContext(browser, media, {
    recordVideo: true,
    storageState: storageStateFile,
  });
  await c.page.goto("/dashboard/langganan");
  await c.page.getByText(/Aktif sampai/).waitFor();
  await settle(c.page, 2000);
  const webmC = await closeAndCollectVideo(c.context, c.page);

  await webmsToGif([webmA, webmB, webmC], path.join(OUT_DIR, "flow-agent-paid-loop.gif"), {
    speed: 1.8,
  });
}

async function captureAutopostFlow(
  browser: Browser,
  media: SampleMedia,
  prisma: PrismaClient,
) {
  log("recording flow-autopost…");
  const { context, page } = await newContext(browser, media, { recordVideo: true });
  await login(page, SARI.email, SARI.password);

  // Connect Instagram + TikTok through the (mock) hosted OAuth bounce.
  await page.goto("/dashboard/sosial");
  await settle(page, 1000);
  const instagramCard = page.getByTestId("social-card-instagram");
  await instagramCard.getByRole("button", { name: "Hubungkan" }).click();
  await page.waitForURL("**/dashboard/sosial?connected=instagram");
  await settle(page, 1000);
  const tiktokCard = page.getByTestId("social-card-tiktok");
  await tiktokCard.getByRole("button", { name: "Hubungkan" }).click();
  await page.waitForURL("**/dashboard/sosial?connected=tiktok");
  await settle(page, 1200);

  // Create + publish a listing (photos intercepted).
  await page.goto("/dashboard/iklan/baru");
  await page.getByLabel("Judul").fill("Rumah Cluster Baru di Bintaro Sektor 9");
  await page
    .getByLabel("Deskripsi")
    .fill(
      "Rumah cluster baru dua lantai di Bintaro Sektor 9. Tiga kamar tidur, smart home system, dekat stasiun dan sekolah.",
    );
  await selectComboOption(page, "Tipe Properti", "Rumah");
  await page.getByLabel(/^Harga/).fill("2350000000");
  await page.getByLabel("Kamar Tidur").fill("3");
  await page.getByLabel("Kamar Mandi").fill("2");
  await selectComboOption(page, "Provinsi", "DKI Jakarta");
  await selectComboOption(page, "Kota/Kabupaten", "Kota Jakarta Selatan");
  await page.getByLabel("Alamat").fill("Jl. Bintaro Utama Sektor 9 No. 3, Jakarta Selatan");
  const photoBuffers = await Promise.all(
    media.photoFiles.slice(4, 6).map(async (file, i) => ({
      name: `foto-${i + 1}.jpg`,
      mimeType: "image/jpeg",
      buffer: await readFile(file),
    })),
  );
  await page.locator('input[type="file"]').setInputFiles(photoBuffers);
  await page.getByAltText("Foto 2").waitFor();
  await page.getByRole("button", { name: "Simpan Draf" }).click();
  await page.waitForURL("**/dashboard/iklan");
  await settle(page, 800);
  const listingRow = page
    .getByRole("listitem")
    .filter({ hasText: "Rumah Cluster Baru di Bintaro" });
  await listingRow.getByRole("button", { name: "Terbitkan" }).click();
  await listingRow.getByText("Terbit", { exact: true }).waitFor();
  await settle(page, 800);

  // Kick the queue worker exactly like the cron does.
  const workerResponse = await context.request.post(`${BASE_URL}/api/jobs/process`, {
    headers: { authorization: `Bearer ${JOBS_SECRET}` },
  });
  if (workerResponse.status() !== 200) {
    throw new Error(`jobs/process returned ${workerResponse.status()}`);
  }

  // Wait for the job to reach SENT, then show the posting history.
  const sari = await prisma.user.findUniqueOrThrow({ where: { email: SARI.email } });
  interface SentJob {
    id: string;
    attempts: {
      zernioPostId: string | null;
      socialAccount: { platform: string; zernioAccountId: string };
    }[];
  }
  let polled: SentJob | null = null;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    polled = await prisma.autopostJob.findFirst({
      where: { agentId: sari.id, status: "SENT" },
      select: {
        id: true,
        attempts: {
          select: {
            zernioPostId: true,
            socialAccount: { select: { platform: true, zernioAccountId: true } },
          },
        },
      },
    });
    if (polled?.attempts.some((a) => a.zernioPostId)) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!polled?.attempts.some((a) => a.zernioPostId))
    throw new Error("autopost job never reached SENT");
  const job: SentJob = polled;

  await page.goto("/dashboard/posting");
  await page.getByTestId("attempt-instagram").getByText("Terkirim").waitFor();
  await settle(page, 1800);

  // Zernio settles the outcome via a real HMAC-signed webhook.
  const byPlatform = (platform: string) =>
    job.attempts.find((a) => a.socialAccount.platform === platform)!.socialAccount;
  const rawBody = JSON.stringify({
    id: `pr-media-${Date.now()}`,
    event: "post.partial",
    timestamp: new Date().toISOString(),
    postId: job.attempts.find((a) => a.zernioPostId)!.zernioPostId,
    results: [
      {
        accountId: byPlatform("INSTAGRAM").zernioAccountId,
        platform: "instagram",
        success: true,
        postUrl: "https://instagram.com/p/pr-media-flow",
      },
      {
        accountId: byPlatform("TIKTOK").zernioAccountId,
        platform: "tiktok",
        success: false,
        error: "Video processing failed on TikTok",
      },
    ],
  });
  const signature = createHmac("sha256", ZERNIO_WEBHOOK_SECRET)
    .update(rawBody, "utf8")
    .digest("hex");
  const webhookResponse = await context.request.post(`${BASE_URL}/api/webhooks/zernio`, {
    headers: { "content-type": "application/json", "x-zernio-signature": signature },
    data: rawBody,
  });
  if (webhookResponse.status() !== 200) {
    throw new Error(`webhook returned ${webhookResponse.status()}`);
  }

  await page.reload();
  await page.getByTestId("attempt-instagram").getByText("Diposting").waitFor();
  await page.getByTestId("attempt-tiktok").getByText("Gagal").waitFor();
  await settle(page, 2200);

  const webm = await closeAndCollectVideo(context, page);
  await webmsToGif([webm], path.join(OUT_DIR, "flow-autopost.gif"), { speed: 1.8 });
}

// --------------------------------------------------------- flagship video

async function renderFlagshipVideo(media: SampleMedia) {
  if (media.photoUrls.length === 0) {
    log("SKIPPING flagship video: no https photo URLs (offline run)");
    return;
  }
  log("rendering flagship reel (real ffmpeg pipeline)…");
  const outPath = path.join(OUT_DIR, "contoh-video-listing.mp4");
  await renderListingReel({
    photos: media.photoUrls.map((url) => ({ url })),
    overlay: {
      title: "Rumah Mewah 2 Lantai dengan Taman Luas di Kemang",
      priceText: "Rp 5,75 Miliar",
      whatsappNumber: null,
      watermark: null,
    },
    audioCategory: null,
    outPath,
  });

  // Recompress if the render lands above the ~5 MB budget.
  let size = (await stat(outPath)).size;
  log(`flagship mp4 → ${Math.round(size / 1024)} KB`);
  for (const pass of [
    { crf: "30", scale: null as string | null },
    { crf: "32", scale: "720:1280" },
  ]) {
    if (size <= 5 * 1024 * 1024) break;
    const recompressed = path.join(VIDEO_TMP_DIR, "flagship-recompressed.mp4");
    await runFfmpeg([
      "-y",
      "-i",
      outPath,
      ...(pass.scale ? ["-vf", `scale=${pass.scale}`] : []),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      pass.crf,
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-an",
      recompressed,
    ]);
    await writeFile(outPath, await readFile(recompressed));
    size = (await stat(outPath)).size;
    log(`flagship mp4 recompressed (crf ${pass.crf}) → ${Math.round(size / 1024)} KB`);
  }

  // Preview GIF: first ~8 s, 480 px wide, palette two-pass, ≤3 MB.
  const previewFile = path.join(OUT_DIR, "contoh-video-listing-preview.gif");
  const attempts: { fps: number; width: number }[] = [
    { fps: 10, width: 480 },
    { fps: 8, width: 420 },
    { fps: 6, width: 380 },
  ];
  for (const { fps, width } of attempts) {
    const palette = path.join(VIDEO_TMP_DIR, "preview-palette.png");
    const scale = `fps=${fps},scale=${width}:-1:flags=lanczos`;
    await runFfmpeg([
      "-y",
      "-t",
      "8",
      "-i",
      outPath,
      "-vf",
      `${scale},palettegen=stats_mode=diff`,
      palette,
    ]);
    await runFfmpeg([
      "-y",
      "-t",
      "8",
      "-i",
      outPath,
      "-i",
      palette,
      "-lavfi",
      `${scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
      previewFile,
    ]);
    const previewSize = (await stat(previewFile)).size;
    log(`preview gif @${fps}fps/${width}px → ${Math.round(previewSize / 1024)} KB`);
    if (previewSize <= 3 * 1024 * 1024) break;
  }
}

// ---------------------------------------------------------------- main

async function main() {
  const args = process.argv.slice(2);
  const skipBuild = args.includes("--skip-build");
  const onlyArg = args.find((arg) => arg.startsWith("--only"));
  const only = onlyArg
    ? new Set((onlyArg.split("=")[1] ?? args[args.indexOf(onlyArg) + 1] ?? "").split(","))
    : null;
  const wants = (section: string) => !only || only.has(section);

  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(VIDEO_TMP_DIR, { recursive: true });

  const media = await prepareSampleMedia();
  const prisma = new PrismaClient();
  let server: ChildProcess | null = null;
  let browser: Browser | null = null;
  try {
    if (wants("stage")) {
      await execFileAsync("npx", ["prisma", "migrate", "deploy"], { cwd: ROOT });
      await stageData(prisma);
    }

    if (wants("screens") || wants("flows")) {
      if (!skipBuild) await buildApp();
      server = await startApp();
      browser = await chromium.launch();
      if (wants("screens")) await captureScreenshots(browser, media);
      if (wants("flows")) {
        await captureBuyerFlow(browser, media);
        await captureAgentPaidLoopFlow(browser, media);
        await captureAutopostFlow(browser, media, prisma);
      }
    }

    if (wants("video")) await renderFlagshipVideo(media);
    log(`done — media written to ${OUT_DIR}`);
  } finally {
    await browser?.close();
    stopApp(server);
    await prisma.$disconnect();
    await rm(VIDEO_TMP_DIR, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
