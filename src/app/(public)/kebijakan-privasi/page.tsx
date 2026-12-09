import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Kebijakan Privasi",
  description:
    "Kebijakan privasi RumahPost mengenai pengumpulan, penggunaan, dan perlindungan data pengguna.",
  alternates: { canonical: "/kebijakan-privasi" },
};

const SECTIONS = [
  {
    title: "Data yang kami kumpulkan",
    content: [
      "Saat Anda membuat akun, kami dapat menyimpan nama, alamat email, nomor WhatsApp, foto profil, nama agensi, dan informasi profil lain yang Anda berikan.",
      "Saat Anda menggunakan layanan, kami memproses data iklan properti, foto atau video, data langganan dan pembayaran, channel sosial yang Anda hubungkan, riwayat posting, serta data teknis yang diperlukan untuk keamanan dan operasional layanan.",
    ],
  },
  {
    title: "Cara kami menggunakan data",
    content: [
      "Data digunakan untuk menyediakan akun dan dashboard, menayangkan iklan, memproses langganan, menghubungkan channel sosial, menjalankan posting otomatis, mencegah penyalahgunaan, memberikan dukungan, dan memenuhi kewajiban hukum.",
      "Nomor WhatsApp agen dapat ditampilkan pada iklan publik agar calon pembeli atau penyewa dapat menghubungi agen secara langsung.",
    ],
  },
  {
    title: "Penyedia layanan dan pembagian data",
    content: [
      "Kami menggunakan penyedia infrastruktur, basis data, penyimpanan media, autentikasi, email, pembayaran, dan integrasi media sosial untuk menjalankan RumahPost. Data dibagikan hanya sejauh diperlukan untuk fungsi tersebut atau bila diwajibkan oleh hukum.",
      "Konten iklan yang diterbitkan bersifat publik. Saat Anda mengaktifkan posting otomatis, konten yang dipilih akan dikirim ke platform sosial yang Anda hubungkan sesuai instruksi Anda dan kebijakan platform tersebut.",
    ],
  },
  {
    title: "Penyimpanan dan keamanan",
    content: [
      "Kami menyimpan data selama akun aktif atau selama diperlukan untuk layanan, keamanan, penyelesaian sengketa, audit, dan kewajiban hukum. Kami menerapkan pengamanan teknis dan organisasi yang wajar, tetapi tidak ada sistem internet yang dapat dijamin sepenuhnya bebas risiko.",
    ],
  },
  {
    title: "Pilihan dan hak Anda",
    content: [
      "Anda dapat memperbarui sebagian data melalui dashboard, memutus channel sosial, membatalkan langganan, atau meminta akses, koreksi, dan penghapusan data sesuai hukum yang berlaku. Permintaan dapat disampaikan melalui kanal kontak resmi RumahPost.",
    ],
  },
  {
    title: "Perubahan kebijakan",
    content: [
      "Kami dapat memperbarui kebijakan ini untuk menyesuaikan layanan atau peraturan. Versi terbaru akan selalu ditampilkan pada halaman ini beserta tanggal pembaruannya.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <p className="text-sm font-semibold text-brand">Terakhir diperbarui 16 Juli 2026</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
        Kebijakan Privasi
      </h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">
        Kebijakan ini menjelaskan cara RumahPost memproses data ketika Anda
        mengunjungi situs, membuat akun, memasang iklan, atau menggunakan fitur
        integrasi sosial.
      </p>

      <div className="mt-10 flex flex-col gap-8">
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h2 className="text-xl font-bold tracking-tight">{section.title}</h2>
            <div className="mt-3 flex flex-col gap-3 text-sm leading-7 text-muted-foreground sm:text-base">
              {section.content.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}
