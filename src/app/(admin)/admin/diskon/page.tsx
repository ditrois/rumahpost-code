import type { Metadata } from "next";

import {
  DiscountCodeForm,
  DiscountCodeToggle,
} from "@/app/(admin)/admin/diskon/discount-code-form";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";
import { discountUsageSummary } from "@/lib/discount-codes";
import { formatRupiah } from "@/lib/format";

export const metadata: Metadata = {
  title: "Kode Diskon",
};

const APPLIES_TO_LABELS: Record<string, string> = {
  BOTH: "Baru & perpanjangan",
  NEW: "Pembelian baru",
  RENEWAL: "Perpanjangan",
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
});

function periodLabel(startsAt: Date | null, endsAt: Date | null): string {
  if (!startsAt && !endsAt) return "Tanpa batas waktu";
  const from = startsAt ? dateFormatter.format(startsAt) : "—";
  const to = endsAt ? dateFormatter.format(endsAt) : "—";
  return `${from} s/d ${to}`;
}

function quotaLabel(used: number, max: number | null): string {
  return max === null ? `${used} / ∞` : `${used} / ${max}`;
}

export default async function AdminDiscountPage() {
  const [codes, plans, usage] = await Promise.all([
    db.discountCode.findMany({
      orderBy: { createdAt: "desc" },
      include: { plan: { select: { name: true } } },
    }),
    db.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    discountUsageSummary(),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Kode Diskon
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Potongan harga untuk pembelian dan perpanjangan paket. Kode
          dinonaktifkan, bukan dihapus, agar riwayat pemakaiannya tetap utuh.
        </p>
      </div>

      <DiscountCodeForm plans={plans} />

      {codes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Belum ada kode diskon.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                <th className="px-4 py-3 font-semibold">Kode</th>
                <th className="px-4 py-3 font-semibold">Diskon</th>
                <th className="px-4 py-3 font-semibold">Paket</th>
                <th className="px-4 py-3 font-semibold">Berlaku</th>
                <th className="px-4 py-3 font-semibold">Periode</th>
                <th className="px-4 py-3 font-semibold">Dipakai</th>
                <th className="px-4 py-3 font-semibold">Total Diskon</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((code) => {
                const stats = usage.get(code.id);
                const used = stats?.redemptions ?? 0;
                return (
                  <tr
                    key={code.id}
                    className="border-t border-border align-middle"
                    data-testid={`discount-${code.code}`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-semibold text-foreground">{code.code}</p>
                      <p className="text-xs text-muted-foreground">{code.name}</p>
                    </td>
                    <td className="px-4 py-3">
                      {code.type === "PERCENTAGE" ? (
                        <>
                          {code.value}%
                          {code.maxDiscountIdr !== null && (
                            <span className="text-xs text-muted-foreground">
                              {" "}
                              (maks. {formatRupiah(code.maxDiscountIdr)})
                            </span>
                          )}
                        </>
                      ) : (
                        formatRupiah(code.value)
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {code.plan?.name ?? "Semua paket"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {APPLIES_TO_LABELS[code.appliesTo] ?? code.appliesTo}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {periodLabel(code.startsAt, code.endsAt)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {quotaLabel(used, code.maxRedemptions)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {formatRupiah(stats?.totalDiscountIdr ?? 0)}
                    </td>
                    <td className="px-4 py-3">
                      {code.isActive ? (
                        <Badge variant="success">Aktif</Badge>
                      ) : (
                        <Badge variant="muted">Nonaktif</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <DiscountCodeToggle
                          id={code.id}
                          isActive={code.isActive}
                          code={code.code}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
