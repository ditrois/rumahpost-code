/**
 * Demo-content seed for a fresh deploy: one demo agent with an active Pro
 * subscription and 12 published listings across 3 cities, so the public
 * marketplace has something to show. NOT part of the default `prisma db
 * seed` — run explicitly with `npm run db:seed:demo` AFTER the base seed
 * (it needs the wilayah rows and the "pro" plan).
 *
 * Idempotent: everything is upserted on fixed unique keys (email, profile
 * slug, listing slug); reruns refresh the same rows and never duplicate.
 *
 * Listings intentionally have NO photos: there is no demo Cloudinary
 * account to resolve placeholder publicIds against, and every public
 * surface (cards, gallery, dashboard) renders a "Tanpa foto" placeholder.
 */
import { PrismaClient, type Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const DEMO_EMAIL = "demo.agen@propertiku.local";
const DEMO_PASSWORD = "demo12345"; // demo/dev only
const DEMO_SLUG = "rina-wijaya-demo";
// Stable publish dates: newest listing first on the homepage, same on every run.
const PUBLISH_BASE = new Date("2026-06-01T03:00:00Z");

// City/province ids are BPS codes from prisma/data (seeded by the base seed).
const JAKSEL = { provinceId: "31", cityId: "3171" }; // Kota Jakarta Selatan
const BANDUNG = { provinceId: "32", cityId: "3273" }; // Kota Bandung
const DENPASAR = { provinceId: "51", cityId: "5171" }; // Kota Denpasar

type DemoListing = Omit<
  Prisma.ListingCreateInput,
  "agent" | "slug" | "province" | "city" | "status" | "publishedAt"
> & { slug: string; provinceId: string; cityId: string };

const LISTINGS: DemoListing[] = [
  {
    slug: "demo-rumah-kemang-asri",
    title: "Rumah Asri 2 Lantai di Kemang",
    description:
      "Rumah dua lantai dengan taman luas di kawasan Kemang. Lingkungan tenang, dekat sekolah internasional dan akses tol JORR. Siap huni.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(4_250_000_000),
    bedrooms: 4,
    bathrooms: 3,
    floors: 2,
    landAreaM2: 250,
    buildingAreaM2: 320,
    certificate: "SHM",
    address: "Jl. Kemang Selatan VIII No. 12, Jakarta Selatan",
    ...JAKSEL,
  },
  {
    slug: "demo-apartemen-senopati-view-kota",
    title: "Apartemen 2BR View Kota di Senopati",
    description:
      "Unit 2 kamar tidur lantai tinggi dengan pemandangan skyline SCBD. Full furnished, akses langsung ke area kuliner Senopati.",
    purpose: "JUAL",
    propertyType: "APARTEMEN",
    priceIdr: BigInt(2_800_000_000),
    bedrooms: 2,
    bathrooms: 2,
    floors: 1,
    buildingAreaM2: 88,
    certificate: "HGB",
    address: "Jl. Senopati Raya No. 41, Jakarta Selatan",
    ...JAKSEL,
  },
  {
    slug: "demo-rumah-cilandak-sewa",
    title: "Rumah Keluarga Nyaman di Cilandak (Sewa Tahunan)",
    description:
      "Rumah satu lantai dengan carport dua mobil di kompleks aman Cilandak. Dekat MRT Fatmawati dan Citos. Minimal sewa satu tahun.",
    purpose: "SEWA",
    rentPeriod: "PER_TAHUN",
    propertyType: "RUMAH",
    priceIdr: BigInt(185_000_000),
    bedrooms: 3,
    bathrooms: 2,
    floors: 1,
    landAreaM2: 200,
    buildingAreaM2: 150,
    certificate: "SHM",
    address: "Jl. Cilandak Tengah III No. 8, Jakarta Selatan",
    ...JAKSEL,
  },
  {
    slug: "demo-ruko-fatmawati-strategis",
    title: "Ruko 3 Lantai Strategis di Fatmawati",
    description:
      "Ruko tiga lantai di jalan utama Fatmawati, cocok untuk kantor atau F&B. Parkir depan luas, listrik 16.500 VA.",
    purpose: "JUAL",
    propertyType: "RUKO",
    priceIdr: BigInt(6_500_000_000),
    floors: 3,
    landAreaM2: 120,
    buildingAreaM2: 300,
    certificate: "HGB",
    address: "Jl. RS Fatmawati Raya No. 77, Jakarta Selatan",
    ...JAKSEL,
  },
  {
    slug: "demo-rumah-dago-pemandangan-kota",
    title: "Rumah Villa Pemandangan Kota di Dago",
    description:
      "Rumah bergaya villa di Dago atas dengan udara sejuk dan pemandangan kota Bandung. Halaman luas, cocok untuk keluarga.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(3_100_000_000),
    bedrooms: 4,
    bathrooms: 3,
    floors: 2,
    landAreaM2: 300,
    buildingAreaM2: 260,
    certificate: "SHM",
    address: "Jl. Bukit Pakar Timur No. 21, Bandung",
    ...BANDUNG,
  },
  {
    slug: "demo-apartemen-braga-sewa-bulanan",
    title: "Apartemen Studio di Braga (Sewa Bulanan)",
    description:
      "Studio full furnished di jantung kota, berjalan kaki ke Braga dan Asia Afrika. Termasuk akses gym dan kolam renang.",
    purpose: "SEWA",
    rentPeriod: "PER_BULAN",
    propertyType: "APARTEMEN",
    priceIdr: BigInt(4_500_000),
    bedrooms: 1,
    bathrooms: 1,
    floors: 1,
    buildingAreaM2: 28,
    certificate: "LAINNYA",
    address: "Jl. Braga No. 99, Bandung",
    ...BANDUNG,
  },
  {
    slug: "demo-tanah-cimahi-kavling",
    title: "Tanah Kavling Siap Bangun di Bandung Utara",
    description:
      "Kavling datar siap bangun di kawasan berkembang Bandung utara. Akses jalan lebar, dekat pintu tol Pasteur.",
    purpose: "JUAL",
    propertyType: "TANAH",
    priceIdr: BigInt(1_200_000_000),
    landAreaM2: 400,
    certificate: "SHM",
    address: "Jl. Sersan Bajuri KM 4, Bandung",
    ...BANDUNG,
  },
  {
    slug: "demo-rumah-buahbatu-cluster",
    title: "Rumah Cluster Modern di Buahbatu",
    description:
      "Rumah baru dalam cluster one-gate system di Buahbatu. Desain modern minimalis, dekat kampus Telkom University.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(1_450_000_000),
    bedrooms: 3,
    bathrooms: 2,
    floors: 2,
    landAreaM2: 112,
    buildingAreaM2: 130,
    certificate: "SHM",
    address: "Jl. Buahbatu Regency Blok C2, Bandung",
    ...BANDUNG,
  },
  {
    slug: "demo-villa-sanur-tepi-pantai",
    title: "Villa Tropis Dekat Pantai Sanur",
    description:
      "Villa tropis dengan kolam renang pribadi, lima menit ke pantai Sanur. Cocok untuk hunian maupun investasi sewa harian.",
    purpose: "JUAL",
    propertyType: "RUMAH",
    priceIdr: BigInt(5_750_000_000),
    bedrooms: 3,
    bathrooms: 3,
    floors: 1,
    landAreaM2: 350,
    buildingAreaM2: 220,
    certificate: "SHM",
    address: "Jl. Danau Tamblingan No. 88, Denpasar",
    ...DENPASAR,
  },
  {
    slug: "demo-rumah-renon-sewa-tahunan",
    title: "Rumah Minimalis di Renon (Sewa Tahunan)",
    description:
      "Rumah minimalis di kawasan perkantoran Renon. Lingkungan tenang, cocok untuk keluarga muda atau profesional.",
    purpose: "SEWA",
    rentPeriod: "PER_TAHUN",
    propertyType: "RUMAH",
    priceIdr: BigInt(95_000_000),
    bedrooms: 2,
    bathrooms: 2,
    floors: 1,
    landAreaM2: 150,
    buildingAreaM2: 110,
    certificate: "SHM",
    address: "Jl. Tukad Yeh Aya No. 15, Denpasar",
    ...DENPASAR,
  },
  {
    slug: "demo-ruko-teuku-umar-sewa",
    title: "Ruko 2 Lantai di Teuku Umar (Sewa Tahunan)",
    description:
      "Ruko dua lantai di koridor bisnis Teuku Umar Denpasar. Cocok untuk showroom, klinik, atau kantor cabang.",
    purpose: "SEWA",
    rentPeriod: "PER_TAHUN",
    propertyType: "RUKO",
    priceIdr: BigInt(150_000_000),
    floors: 2,
    landAreaM2: 100,
    buildingAreaM2: 180,
    certificate: "HGB",
    address: "Jl. Teuku Umar No. 210, Denpasar",
    ...DENPASAR,
  },
  {
    slug: "demo-tanah-padanggalak-view-sawah",
    title: "Tanah View Sawah di Padanggalak",
    description:
      "Tanah dengan pemandangan sawah dan sungai di Padanggalak, Sanur Kaja. Sertifikat SHM, cocok untuk villa.",
    purpose: "JUAL",
    propertyType: "TANAH",
    priceIdr: BigInt(2_400_000_000),
    landAreaM2: 600,
    certificate: "SHM",
    address: "Jl. Padanggalak, Sanur Kaja, Denpasar",
    ...DENPASAR,
  },
];

async function main() {
  // Guards: the base seed (plans + wilayah) must have run first.
  const plan = await prisma.subscriptionPlan.findUnique({
    where: { code: "pro" },
  });
  if (!plan) {
    throw new Error('Plan "pro" not found — run `npx prisma db seed` first.');
  }
  const cityCount = await prisma.city.count({
    where: { id: { in: [JAKSEL.cityId, BANDUNG.cityId, DENPASAR.cityId] } },
  });
  if (cityCount < 3) {
    throw new Error("Wilayah rows missing — run `npx prisma db seed` first.");
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { name: "Rina Wijaya", passwordHash },
    create: {
      name: "Rina Wijaya",
      email: DEMO_EMAIL,
      role: "AGENT",
      passwordHash,
    },
  });

  await prisma.agentProfile.upsert({
    where: { userId: user.id },
    update: { slug: DEMO_SLUG },
    create: {
      userId: user.id,
      slug: DEMO_SLUG,
      whatsappPhone: "6281234567890",
      agencyName: "Wijaya Properti",
      bio: "Agen properti demo untuk RumahPost.",
    },
  });

  // Active Pro subscription: extend the existing demo one or create it.
  const now = new Date();
  const endsAt = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
  const active = await prisma.subscription.findFirst({
    where: { agentId: user.id, status: "ACTIVE" },
  });
  if (active) {
    await prisma.subscription.update({
      where: { id: active.id },
      data: { planId: plan.id, endsAt },
    });
  } else {
    await prisma.subscription.create({
      data: {
        agentId: user.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: now,
        endsAt,
      },
    });
  }

  for (const [index, { slug, provinceId, cityId, ...listing }] of
    LISTINGS.entries()) {
    const publishedAt = new Date(
      PUBLISH_BASE.getTime() + index * 24 * 60 * 60 * 1000,
    );
    const data = {
      ...listing,
      status: "PUBLISHED" as const,
      publishedAt,
      agent: { connect: { id: user.id } },
      province: { connect: { id: provinceId } },
      city: { connect: { id: cityId } },
    };
    await prisma.listing.upsert({
      where: { slug },
      update: data,
      create: { slug, ...data },
    });
  }

  console.log(
    `Seeded demo agent ${DEMO_EMAIL} (password: ${DEMO_PASSWORD}) with ` +
      `${LISTINGS.length} published listings across 3 cities`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
