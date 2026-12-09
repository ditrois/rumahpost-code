import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Syarat dan Ketentuan",
  description:
    "Syarat dan ketentuan penggunaan marketplace properti dan fitur auto-posting RumahPost.",
  alternates: { canonical: "/syarat-ketentuan" },
};

const SECTIONS = [
  {
    title: "Akun dan kelayakan",
    content: [
      "Anda harus memberikan informasi yang benar, menjaga keamanan kredensial, dan bertanggung jawab atas aktivitas akun Anda. RumahPost dapat membatasi atau menangguhkan akun yang melanggar ketentuan ini, membahayakan pengguna lain, atau menyalahgunakan layanan.",
    ],
  },
  {
    title: "Iklan properti",
    content: [
      "Agen bertanggung jawab atas keakuratan harga, lokasi, legalitas, ketersediaan, foto, deskripsi, dan seluruh klaim dalam iklan. Anda hanya boleh mengunggah materi yang berhak Anda gunakan dan tidak boleh menerbitkan konten menipu, diskriminatif, melanggar hukum, atau melanggar hak pihak lain.",
      "RumahPost menyediakan sarana publikasi dan dapat memoderasi, menolak, mengarsipkan, atau menghapus iklan yang melanggar ketentuan. RumahPost bukan pihak dalam negosiasi atau transaksi antara agen dan calon pembeli atau penyewa.",
    ],
  },
  {
    title: "Integrasi dan posting sosial",
    content: [
      "Fitur posting otomatis bekerja melalui platform pihak ketiga dan hanya pada channel yang Anda hubungkan. Anda mengizinkan RumahPost memproses dan mengirim konten yang dipilih ke platform tersebut. Ketersediaan, format, jangkauan, dan keberhasilan posting juga tunduk pada kebijakan serta kondisi teknis platform terkait.",
    ],
  },
  {
    title: "Langganan dan pembayaran",
    content: [
      "Fitur tertentu memerlukan paket berbayar. Harga, durasi, dan kuota ditampilkan sebelum Anda memilih paket. Aktivasi dapat memerlukan verifikasi pembayaran. Kecuali diwajibkan lain oleh hukum, pembayaran yang telah disetujui tidak dapat dikembalikan setelah layanan aktif.",
    ],
  },
  {
    title: "Batasan layanan",
    content: [
      "Kami berupaya menjaga layanan tetap tersedia dan aman, namun tidak menjamin layanan selalu tanpa gangguan atau bahwa setiap iklan maupun posting sosial menghasilkan transaksi. Sepanjang diizinkan hukum, RumahPost tidak bertanggung jawab atas kerugian tidak langsung, tindakan pengguna lain, atau kegagalan layanan pihak ketiga.",
    ],
  },
  {
    title: "Perubahan dan penghentian",
    content: [
      "Kami dapat mengubah fitur atau ketentuan untuk alasan operasional, keamanan, hukum, atau pengembangan produk. Perubahan penting akan ditampilkan melalui layanan. Penggunaan berlanjut setelah perubahan berlaku berarti Anda menerima versi terbaru.",
    ],
  },
  {
    title: "Hukum yang berlaku",
    content: [
      "Ketentuan ini diatur oleh hukum Republik Indonesia. Para pihak akan terlebih dahulu berupaya menyelesaikan sengketa secara musyawarah sebelum menggunakan forum penyelesaian sengketa yang berwenang.",
    ],
  },
];

export default function TermsPage() {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <p className="text-sm font-semibold text-brand">Terakhir diperbarui 16 Juli 2026</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
        Syarat dan Ketentuan
      </h1>
      <p className="mt-4 text-base leading-relaxed text-muted-foreground">
        Dengan mengakses atau menggunakan RumahPost, Anda menyetujui ketentuan
        berikut. Jika Anda tidak menyetujuinya, jangan gunakan layanan.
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
