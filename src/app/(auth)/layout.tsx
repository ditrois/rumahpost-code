import { Check, Home } from "lucide-react";

const VALUE_POINTS = [
  "Pasang sekali, sebar ke Instagram, Facebook, TikTok, dan lainnya",
  "Jangkau lebih banyak pembeli tanpa repot posting manual",
  "Kelola semua iklan dan sosial media dari satu dashboard",
];

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* Brand value-prop panel */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand-strong to-brand p-12 text-white lg:flex lg:flex-col lg:justify-between">
        {/* decorative glow */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -bottom-24 size-[420px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.14),transparent_70%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-20 -left-16 size-72 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.08),transparent_70%)]"
        />

        <div className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-white/15">
            <Home className="size-5" />
          </span>
          <span className="text-xl font-extrabold tracking-tight">
            RumahPost
          </span>
        </div>

        <div className="relative">
          <h2 className="max-w-md text-4xl leading-tight font-extrabold tracking-tight text-balance">
            Pasang sekali, sebarkan ke channel sosial Anda.
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/85">
            Kelola pemasaran properti dari satu tempat dan kurangi pekerjaan
            posting berulang di setiap platform.
          </p>
          <ul className="mt-8 flex flex-col gap-3.5">
            {VALUE_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-white/20">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                <span className="text-sm leading-relaxed text-white/90">
                  {point}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex gap-10">
          <div>
            <div className="text-2xl font-extrabold">6 platform</div>
            <div className="text-[13px] text-white/70">Didukung</div>
          </div>
          <div>
            <div className="text-2xl font-extrabold">1 dashboard</div>
            <div className="text-[13px] text-white/70">Untuk semua iklan</div>
          </div>
        </div>
      </aside>

      {/* Form panel */}
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-brand-tint/40 px-6 py-14 dark:bg-background">
        {/* Compact brand mark for mobile where the panel is hidden */}
        <div className="mb-8 flex items-center gap-2.5 lg:hidden">
          <span className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-brand-strong to-brand text-white">
            <Home className="size-5" />
          </span>
          <span className="text-lg font-extrabold tracking-tight">
            RumahPost
          </span>
        </div>

        <div className="w-full max-w-md">{children}</div>
      </div>
    </main>
  );
}
