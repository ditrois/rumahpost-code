import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CreditCard,
  FileSpreadsheet,
  Film,
  Gauge,
  Globe2,
  MessageSquareText,
  Share2,
  ShieldCheck,
  UserPlus,
} from "lucide-react";

import { PlatformIcon } from "@/components/social/platform-icon";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { db } from "@/lib/db";
import { formatRupiah } from "@/lib/format";
import {
  HIDDEN_PRICE_TEXT,
  OVERLAY_TEMPLATES,
  TEMPLATE_DESCRIPTIONS,
  TEMPLATE_LABELS,
} from "@/lib/image/overlay-templates";
import {
  MIN_GAP_MINUTES,
  WINDOW_END_HOUR,
  WINDOW_START_HOUR,
} from "@/lib/posting/slot-generator";
import { PLATFORM_META, PLATFORM_ORDER } from "@/lib/social/platforms";
import { cn } from "@/lib/utils";
import { TARGET_SECONDS } from "@/lib/video/media-plan";

// Rendered per request rather than prerendered at build, for the same reason
// as the homepage and the sitemap: this route reads plans from Postgres, and
// prerendering would run that read inside the build container against the
// production database. `connection()` defers the query to a real request, so
// a deploy never depends on the database being reachable or already migrated.

export const metadata: Metadata = {
  title: "Harga & Cara Kerja",
  description:
    "Paket langganan RumahPost untuk agen properti: pasang iklan, dan biarkan sistem memposting listing Anda ke Instagram, Facebook, TikTok, X, Threads, dan YouTube setiap hari.",
  alternates: { canonical: "/harga" },
};

/** The plan highlighted on the pricing grid, matching the dashboard. */
const RECOMMENDED_CODE = "pro";

/** Whole hour as Indonesian clock time, e.g. 7 -> "07.00". */
function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}.00`;
}

const STEPS = [
  {
    icon: UserPlus,
    title: "Daftar akun agen",
    body: "Buat akun dengan nama, email, dan nomor WhatsApp Anda. Pendaftaran gratis — Anda baru membayar saat memilih paket.",
  },
  {
    icon: CreditCard,
    title: "Pilih paket dan bayar",
    body: "Pilih paket yang sesuai, transfer sesuai nominal yang tertera, lalu unggah bukti pembayaran. Admin memverifikasi dan langganan Anda aktif.",
  },
  {
    icon: Building2,
    title: "Pasang iklan properti",
    body: "Isi formulir iklan lengkap dengan foto, atau impor massal dari file ekspor Rumah123. Setiap iklan terbit mendapat halamannya sendiri di RumahPost.",
  },
  {
    icon: Share2,
    title: "Hubungkan channel sosial",
    body: "Hubungkan akun sosial media Anda sekali saja. Setelah itu sistem menyusun kontennya dan memposting sendiri setiap hari, tanpa Anda buka aplikasi apa pun.",
  },
];

const FEATURES = [
  {
    icon: Globe2,
    title: "Halaman iklan yang bisa ditemukan",
    body: "Setiap iklan punya alamat sendiri, muncul di pencarian dan halaman kategori RumahPost, terdaftar di sitemap, dan tampil di halaman profil agen Anda. Calon pembeli menghubungi Anda langsung lewat tombol WhatsApp.",
  },
  {
    icon: Film,
    title: `Reel ${TARGET_SECONDS} detik dibuat otomatis`,
    body: `Foto iklan Anda dirangkai menjadi video ${TARGET_SECONDS} detik lengkap dengan musik latar dari pustaka audio RumahPost. Urutannya diacak setiap kali dibuat, jadi satu iklan yang diposting berulang tidak menghasilkan video yang itu-itu saja.`,
  },
  {
    icon: MessageSquareText,
    title: "Caption tersusun sendiri",
    body: "Judul, harga, lokasi, dan spesifikasi properti disusun menjadi caption, dengan panjang yang sudah disesuaikan dengan batas masing-masing platform.",
  },
  {
    icon: ShieldCheck,
    title: "Watermark dan privasi harga",
    body: `Tambahkan watermark teks Anda sendiri pada konten. Bila harga tidak ingin ditampilkan, ganti dengan ajakan berkomentar — konten akan menampilkan “${HIDDEN_PRICE_TEXT}”.`,
  },
  {
    icon: FileSpreadsheet,
    title: "Impor massal dari Rumah123",
    body: "Sudah punya listing di Rumah123? Unggah file ekspornya dan iklan dibuat sekaligus beserta fotonya, tanpa mengetik ulang satu per satu.",
  },
  {
    icon: Gauge,
    title: "Riwayat dan kendali penuh",
    body: "Lihat jadwal posting hari ini, status tiap slot, dan hasil pengiriman ke tiap channel. Butuh sesuatu tayang sekarang? Gunakan posting ulang manual, tersedia sekali per 24 jam per iklan.",
  },
];

const PAYMENT_STEPS = [
  {
    title: "Pilih paket",
    body: "Dari dashboard langganan, pilih paket yang Anda inginkan. Punya kode diskon? Masukkan sebelum memilih paket dan harganya langsung menyesuaikan.",
  },
  {
    title: "Transfer sesuai nominal unik",
    body: "Setiap tagihan mendapat kode unik tiga digit yang ditambahkan ke harga paket. Transfer persis sebesar nominal itu — kode unik inilah yang membuat pembayaran Anda mudah dicocokkan.",
  },
  {
    title: "Unggah bukti pembayaran",
    body: "Bayar lewat transfer bank atau QRIS ke rekening yang ditampilkan, lalu unggah foto bukti transfernya di halaman langganan.",
  },
  {
    title: "Verifikasi dan aktif",
    body: "Admin memeriksa pembayaran Anda. Setelah disetujui, langganan aktif selama durasi paket dan Anda bisa langsung menerbitkan iklan.",
  },
];

const FAQ = [
  {
    question: "Apakah ada uji coba gratis?",
    answer:
      "Mendaftar dan menyiapkan iklan sebagai draf tidak dipungut biaya, tetapi menerbitkan iklan dan posting otomatis memerlukan langganan aktif. Tidak ada periode uji coba gratis.",
  },
  {
    question: "Apa yang terjadi kalau langganan saya habis?",
    answer:
      "Kami mengirim email pengingat 7 hari dan 1 hari sebelum berakhir. Saat langganan berakhir, posting otomatis berhenti dan Anda tidak bisa menerbitkan iklan baru. Channel sosial diputus 1 hari setelahnya, dan iklan yang sudah tayang tetap online selama 7 hari sebelum diarsipkan. Perpanjang sebelum masa itu lewat dan semuanya berjalan seperti biasa.",
  },
  {
    question: "Kalau saya perpanjang lebih awal, apakah sisa hari saya hangus?",
    answer:
      "Tidak. Perpanjangan menyambung dari tanggal berakhir yang sedang berjalan, bukan menimpanya — sisa hari Anda tetap terhitung.",
  },
  {
    question: "Bagaimana kuota iklan aktif dihitung?",
    answer:
      "Yang dihitung hanya iklan berstatus terbit. Iklan draf, terjual, dan terarsip tidak memakai kuota, jadi mengarsipkan iklan lama membebaskan slot untuk iklan baru.",
  },
  {
    question: "Bisakah saya pindah paket?",
    answer:
      "Bisa. Pilih paket lain pada pembelian berikutnya, dan kuota mengikuti paket yang aktif. Selesaikan dulu pembayaran yang sedang berjalan sebelum memulai pembelian baru.",
  },
  {
    question: "Apakah saya harus menyiapkan video sendiri?",
    answer:
      "Tidak perlu. Anda cukup mengunggah foto — minimal satu foto untuk bisa menerbitkan iklan — dan sistem yang menyusun video beserta musiknya. Anda tetap boleh melampirkan video sendiri bila punya.",
  },
];

interface PlanRow {
  code: string;
  name: string;
  priceIdr: number;
  durationDays: number;
  maxActiveListings: number;
  maxChannels: number;
  postsPerDay: number;
}

/** Quota rows of the comparison table, read straight off each plan. */
const COMPARISON_ROWS: {
  label: string;
  value: (plan: PlanRow) => string;
}[] = [
  { label: "Harga", value: (plan) => formatRupiah(plan.priceIdr) },
  { label: "Masa aktif", value: (plan) => `${plan.durationDays} hari` },
  {
    label: "Iklan aktif",
    value: (plan) => `${plan.maxActiveListings} iklan`,
  },
  {
    label: "Channel sosial media",
    value: (plan) => `${plan.maxChannels} channel`,
  },
  {
    label: "Posting otomatis per hari",
    value: (plan) => `${plan.postsPerDay}x`,
  },
];

/** Included in every plan, so the cells only differ in wording, not value. */
const SHARED_FEATURES = [
  "Halaman iklan publik dan profil agen",
  `Reel ${TARGET_SECONDS} detik otomatis dengan musik`,
  "Pilihan format video atau gambar per platform",
  "Impor massal dari ekspor Rumah123",
  "Riwayat posting dan posting ulang manual",
];

function planFeatures(plan: PlanRow): string[] {
  return [
    `${plan.maxActiveListings} iklan aktif`,
    `${plan.maxChannels} channel sosial media`,
    `${plan.postsPerDay}x posting otomatis per hari`,
    `Masa aktif ${plan.durationDays} hari`,
    "Reel otomatis, caption, dan watermark",
  ];
}

export default async function HargaPage() {
  await connection();

  const plans: PlanRow[] = await db.subscriptionPlan.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
    select: {
      code: true,
      name: true,
      priceIdr: true,
      durationDays: true,
      maxActiveListings: true,
      maxChannels: true,
      postsPerDay: true,
    },
  });

  const entryPlan = plans.reduce<PlanRow | null>(
    (cheapest, plan) =>
      cheapest === null || plan.priceIdr < cheapest.priceIdr ? plan : cheapest,
    null,
  );

  return (
    <div className="flex flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-strong via-brand to-brand-press">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-white/10 blur-2xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-black/10 blur-2xl"
        />
        <div className="relative mx-auto w-full max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-24">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white">
            <span className="size-1.5 rounded-full bg-white" />
            Untuk Agen Properti
          </span>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
            Harga &amp; Cara Kerja
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-white/90 sm:text-lg">
            Pasang iklan properti Anda sekali. RumahPost menayangkannya di
            marketplace, membuatkan kontennya, dan mempostingnya ke channel
            sosial media Anda setiap hari — otomatis.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/daftar"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "border-transparent bg-white text-brand-press hover:bg-white/90 hover:text-brand-press",
              )}
            >
              Daftar sebagai Agen
              <ArrowRight className="size-4" />
            </Link>
            {entryPlan && (
              <span className="text-sm font-semibold text-white/85">
                Mulai {formatRupiah(entryPlan.priceIdr)}/
                {entryPlan.durationDays} hari
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        {/* Cara kerja */}
        <section className="mt-14 flex flex-col gap-6">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              Cara kerja RumahPost
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Empat langkah, dan setelah itu berjalan sendiri.
            </p>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li
                key={step.title}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
                    <step.icon className="size-5" />
                  </span>
                  <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                    Langkah {index + 1}
                  </span>
                </div>
                <h3 className="font-heading text-base font-bold tracking-tight">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
        </section>

        {/* Platform yang didukung */}
        <section className="mt-14 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-strong to-brand p-8 sm:p-12">
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Enam platform, satu kali pasang
              </h2>
              <p className="mt-3 max-w-md text-white/90">
                Hubungkan channel yang Anda punya. Iklan yang sama tayang di
                semua channel terhubung, dengan format yang bisa Anda tentukan
                sendiri untuk masing-masing platform.
              </p>
            </div>
            <div className="flex flex-col items-center gap-4">
              <div className="flex flex-wrap justify-center gap-3">
                {PLATFORM_ORDER.map((platform) => (
                  <div
                    key={platform}
                    className="flex flex-col items-center gap-2"
                  >
                    <PlatformIcon
                      platform={platform}
                      className="size-14 rounded-2xl shadow-md ring-1 ring-white/20"
                    />
                    <span className="text-xs font-semibold text-white/85">
                      {PLATFORM_META[platform].label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Fitur */}
        <section className="mt-14 flex flex-col gap-6">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              Yang Anda dapatkan
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Semua paket memakai mesin yang sama — yang membedakan hanya
              kuotanya.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div
                key={feature.title}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
                  <feature.icon className="size-5" />
                </span>
                <h3 className="font-heading text-base font-bold tracking-tight">
                  {feature.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {feature.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Format per platform */}
        <section className="mt-14 flex flex-col gap-6">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              Video atau gambar — Anda yang menentukan
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Setiap channel bisa diatur sendiri: kirim reel video, atau kirim
              foto iklan dengan salah satu template overlay di bawah ini.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {OVERLAY_TEMPLATES.map((template) => (
              <div
                key={template}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5 shadow-sm"
              >
                <h3 className="font-heading text-base font-bold tracking-tight">
                  {TEMPLATE_LABELS[template]}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {TEMPLATE_DESCRIPTIONS[template]}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Jadwal posting */}
        <section className="mt-14 flex flex-col gap-6">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              Jadwal posting otomatis
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Anda menentukan berapa kali sehari ingin tayang (sampai batas
              paket Anda) dan zona waktunya. Selebihnya diatur sistem.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
                <CalendarClock className="size-5" />
              </span>
              <h3 className="font-heading text-base font-bold tracking-tight">
                Jam tayang wajar
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Posting hanya terjadi antara pukul{" "}
                {formatHour(WINDOW_START_HOUR)} dan{" "}
                {formatHour(WINDOW_END_HOUR)} waktu lokal Anda, jadi konten
                tidak pernah tayang tengah malam.
              </p>
            </div>
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
                <Gauge className="size-5" />
              </span>
              <h3 className="font-heading text-base font-bold tracking-tight">
                Jam acak, jarak terjaga
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Jam tayang diacak setiap hari dengan jarak minimal{" "}
                {MIN_GAP_MINUTES} menit antar posting, sehingga polanya tidak
                terlihat seperti mesin dan tidak menumpuk.
              </p>
            </div>
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand">
                <Building2 className="size-5" />
              </span>
              <h3 className="font-heading text-base font-bold tracking-tight">
                Giliran yang adil
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Iklan yang belum pernah diposting didahulukan, lalu yang paling
                lama tidak tayang. Seluruh listing Anda kebagian giliran, bukan
                hanya yang terbaru.
              </p>
            </div>
          </div>
        </section>

        {/* Paket */}
        <section id="paket" className="mt-16 flex flex-col gap-6">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              Paket langganan
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Tanpa kontrak jangka panjang. Perpanjang saat masa aktif hampir
              habis.
            </p>
          </div>

          {plans.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-12 text-center text-muted-foreground">
              Paket langganan belum tersedia. Silakan hubungi kami di{" "}
              <a href="https://rumahpost.com" className="text-brand">
                rumahpost.com
              </a>
              .
            </p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {plans.map((plan) => {
                  const recommended = plan.code === RECOMMENDED_CODE;
                  return (
                    <Card
                      key={plan.code}
                      className={cn(
                        "flex flex-col",
                        recommended &&
                          "border-brand shadow-md ring-1 ring-brand/40",
                      )}
                    >
                      {/* Badge lives in the header's action slot rather than
                          floating above the card's top edge: Card sets
                          overflow-hidden, which clips anything positioned
                          outside its bounds. */}
                      <CardHeader>
                        <CardTitle className="text-base">{plan.name}</CardTitle>
                        {recommended && (
                          <CardAction>
                            <Badge variant="brand">Rekomendasi</Badge>
                          </CardAction>
                        )}
                      </CardHeader>
                      <CardContent className="flex-1">
                        <p className="font-heading text-2xl font-extrabold tracking-tight tabular-nums">
                          {formatRupiah(plan.priceIdr)}
                          <span className="text-sm font-normal text-muted-foreground">
                            /{plan.durationDays} hari
                          </span>
                        </p>
                        <ul className="mt-4 flex flex-col gap-2 text-sm">
                          {planFeatures(plan).map((feature) => (
                            <li
                              key={feature}
                              className="flex items-center gap-2"
                            >
                              <Check className="size-4 shrink-0 text-brand" />
                              <span className="text-muted-foreground">
                                {feature}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                      <CardFooter>
                        <Link
                          href="/dashboard/langganan"
                          className={cn(
                            buttonVariants({
                              variant: recommended ? "default" : "outline",
                            }),
                            "w-full",
                          )}
                        >
                          Pilih {plan.name}
                        </Link>
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>

              {/* Perbandingan */}
              <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
                <table className="w-full min-w-3xl text-sm">
                  <caption className="sr-only">
                    Perbandingan kuota tiap paket langganan RumahPost
                  </caption>
                  <thead className="border-b border-border bg-muted/50 text-left text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Perbandingan
                      </th>
                      {plans.map((plan) => (
                        <th
                          scope="col"
                          key={plan.code}
                          className="px-4 py-2.5 font-medium"
                        >
                          {plan.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {COMPARISON_ROWS.map((row) => (
                      <tr
                        key={row.label}
                        className="border-t border-border first:border-t-0"
                      >
                        <th
                          scope="row"
                          className="px-4 py-3 text-left font-medium"
                        >
                          {row.label}
                        </th>
                        {plans.map((plan) => (
                          <td
                            key={plan.code}
                            className="px-4 py-3 tabular-nums text-muted-foreground"
                          >
                            {row.value(plan)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {SHARED_FEATURES.map((feature) => (
                      <tr key={feature} className="border-t border-border">
                        <th
                          scope="row"
                          className="px-4 py-3 text-left font-medium"
                        >
                          {feature}
                        </th>
                        {plans.map((plan) => (
                          <td key={plan.code} className="px-4 py-3">
                            <Check
                              className="size-4 text-brand"
                              aria-label="Termasuk"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Pembayaran */}
        <section className="mt-16 flex flex-col gap-6">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              Cara pembayaran
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Pembayaran dilakukan lewat transfer bank atau QRIS, lalu
              diverifikasi manual oleh admin.
            </p>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PAYMENT_STEPS.map((step, index) => (
              <li
                key={step.title}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5 shadow-sm"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-sm font-bold text-brand">
                  {index + 1}
                </span>
                <h3 className="font-heading text-base font-bold tracking-tight">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
          <div className="rounded-xl border border-border bg-secondary p-5 text-sm leading-relaxed text-muted-foreground">
            <p>
              <span className="font-semibold text-foreground">
                Perpanjangan menyambung, bukan menimpa.
              </span>{" "}
              Bila Anda memperpanjang sebelum masa aktif habis, durasi paket
              baru dihitung mulai dari tanggal berakhir yang sedang berjalan.
              Kami juga mengirim email pengingat 7 hari dan 1 hari sebelum
              langganan berakhir.
            </p>
            <p className="mt-3">
              <span className="font-semibold text-foreground">
                Kode diskon.
              </span>{" "}
              Kode berlaku atas harga paket dan tidak memotong kode unik
              pembayaran. Sebuah kode bisa dibatasi untuk paket tertentu, untuk
              pembelian pertama atau perpanjangan saja, dan punya masa berlaku
              sendiri.
            </p>
          </div>
        </section>

        {/* FAQ */}
        <section className="mt-16 flex flex-col gap-6">
          <h2 className="text-2xl font-extrabold tracking-tight">
            Pertanyaan yang sering diajukan
          </h2>
          <dl className="grid gap-4 md:grid-cols-2">
            {FAQ.map((item) => (
              <div
                key={item.question}
                className="rounded-xl border border-border bg-card p-5 shadow-sm"
              >
                <dt className="font-heading text-base font-bold tracking-tight">
                  {item.question}
                </dt>
                <dd className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* CTA penutup */}
        <section className="my-16 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-strong to-brand p-8 text-center sm:p-12">
          <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Siap mulai?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-white/90">
            Daftar gratis, siapkan iklan pertama Anda, lalu pilih paket saat
            Anda siap menerbitkannya.
          </p>
          <div className="mt-6 flex justify-center">
            <Link
              href="/daftar"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "border-transparent bg-white text-brand-press hover:bg-white/90 hover:text-brand-press",
              )}
            >
              Daftar sebagai Agen
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
