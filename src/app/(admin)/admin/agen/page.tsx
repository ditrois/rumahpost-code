import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { MessageCircle, Search, Users } from "lucide-react";

import { AgentSuspendToggle } from "@/app/(admin)/admin/agen/agent-suspend-toggle";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/db";
import { buildAgentWhatsappLink } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: "Agen",
};

const PAGE_SIZE = 20;

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
});

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

export default async function AdminAgenPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const params = await searchParams;
  const query = (params.q ?? "").trim();
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const now = new Date();

  const where: Prisma.UserWhereInput = {
    role: "AGENT",
    ...(query
      ? {
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, agents, publishedCounts] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        suspendedAt: true,
        agentProfile: { select: { whatsappPhone: true } },
        _count: { select: { listings: true } },
        subscriptions: {
          where: { status: "ACTIVE", endsAt: { gt: now } },
          orderBy: { endsAt: "desc" },
          take: 1,
          select: { endsAt: true, plan: { select: { name: true } } },
        },
      },
    }),
    db.listing.groupBy({
      by: ["agentId"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
    }),
  ]);
  const publishedByAgent = new Map(
    publishedCounts.map((row) => [row.agentId, row._count._all]),
  );

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const buildHref = (targetPage: number) => {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (targetPage > 1) search.set("page", String(targetPage));
    const qs = search.toString();
    return qs ? `/admin/agen?${qs}` : "/admin/agen";
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Search */}
      <form method="get" className="relative max-w-sm">
        <Label htmlFor="agent-search" className="sr-only">
          Cari agen
        </Label>
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id="agent-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Cari agen atau email…"
          className="pl-9"
        />
      </form>

      {agents.length === 0 ? (
        <EmptyState query={query} />
      ) : (
        <>
          {/* Desktop table */}
          {/* overflow-x-auto, not overflow-hidden: the action column sits at the
              far edge and was being clipped outright on narrower screens,
              with no way to reach it. */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card shadow-sm md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  <th className="px-4 py-3 font-semibold">Agen</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Langganan</th>
                  <th className="px-4 py-3 font-semibold">Bergabung</th>
                  <th className="px-4 py-3 font-semibold">Iklan</th>
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((agent) => {
                  const active = agent.subscriptions[0];
                  const suspended = agent.suspendedAt !== null;
                  return (
                    <tr
                      key={agent.id}
                      className="border-t border-border align-middle transition-colors hover:bg-muted/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-admin-tint text-xs font-bold text-admin">
                            {initialsOf(agent.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">
                              {agent.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {agent.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {suspended ? (
                          <Badge variant="destructive">Ditangguhkan</Badge>
                        ) : (
                          <Badge variant="success">Aktif</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {active?.endsAt ? (
                          <>
                            <p className="font-medium text-foreground">
                              {active.plan.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              sampai {dateFormatter.format(active.endsAt)}
                            </p>
                          </>
                        ) : (
                          <span className="text-muted-foreground">
                            Tidak aktif
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {dateFormatter.format(agent.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold tabular-nums text-foreground">
                          {publishedByAgent.get(agent.id) ?? 0}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          / {agent._count.listings}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <WhatsappAction
                            phone={agent.agentProfile?.whatsappPhone ?? null}
                            agentName={agent.name}
                            compact
                          />
                          <AgentSuspendToggle
                            userId={agent.id}
                            agentName={agent.name}
                            suspended={suspended}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="flex flex-col gap-3 md:hidden">
            {agents.map((agent) => {
              const active = agent.subscriptions[0];
              const suspended = agent.suspendedAt !== null;
              return (
                <div
                  key={agent.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-admin-tint text-sm font-bold text-admin">
                      {initialsOf(agent.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-foreground">
                        {agent.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {agent.email}
                      </p>
                    </div>
                    {suspended ? (
                      <Badge variant="destructive">Ditangguhkan</Badge>
                    ) : (
                      <Badge variant="success">Aktif</Badge>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {active?.plan.name ?? "Tanpa langganan"} ·{" "}
                      {publishedByAgent.get(agent.id) ?? 0}/
                      {agent._count.listings} iklan
                    </span>
                    <span>{dateFormatter.format(agent.createdAt)}</span>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <WhatsappAction
                      phone={agent.agentProfile?.whatsappPhone ?? null}
                      agentName={agent.name}
                    />
                    <AgentSuspendToggle
                      userId={agent.id}
                      agentName={agent.name}
                      suspended={suspended}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                Halaman {page} dari {totalPages} · {total} agen
              </span>
              <div className="flex gap-2">
                <PageLink
                  href={buildHref(page - 1)}
                  disabled={page <= 1}
                  label="Sebelumnya"
                />
                <PageLink
                  href={buildHref(page + 1)}
                  disabled={page >= totalPages}
                  label="Berikutnya"
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Opens a WhatsApp chat with the agent, prefilled with a neutral opener.
 *
 * `AgentProfile` is optional on `User`, so an agent who registered but never
 * completed their profile has no number. That renders as a muted,
 * non-interactive icon rather than nothing at all: a silently absent button
 * reads as a bug, while this says why it cannot be clicked.
 */
function WhatsappAction({
  phone,
  agentName,
  compact = false,
}: {
  phone: string | null;
  agentName: string;
  compact?: boolean;
}) {
  if (!phone) {
    return (
      <span
        title="Nomor WhatsApp belum diisi"
        className={`inline-flex h-9 cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-border text-sm font-medium text-muted-foreground/50 select-none ${
          compact ? "w-9" : "px-3"
        }`}
      >
        <MessageCircle className="size-4" aria-hidden />
        {compact ? null : "WhatsApp"}
        <span className="sr-only">
          {agentName} belum mengisi nomor WhatsApp
        </span>
      </span>
    );
  }

  return (
    <a
      href={buildAgentWhatsappLink({ phone, agentName })}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-green-600 text-sm font-bold text-white transition-colors hover:bg-green-700 ${
        compact ? "w-9" : "px-3"
      }`}
    >
      <MessageCircle className="size-4" aria-hidden />
      {compact ? null : "WhatsApp"}
      <span className="sr-only">Hubungi {agentName} via WhatsApp</span>
    </a>
  );
}

function EmptyState({ query }: { query: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-admin-tint text-admin">
        <Users className="size-6" aria-hidden />
      </span>
      <p className="text-muted-foreground">
        {query
          ? `Tidak ada agen yang cocok dengan “${query}”.`
          : "Belum ada agen terdaftar."}
      </p>
    </div>
  );
}

function PageLink({
  href,
  disabled,
  label,
}: {
  href: string;
  disabled: boolean;
  label: string;
}) {
  if (disabled) {
    return (
      <span className="cursor-not-allowed rounded-lg border border-border px-3 py-1.5 text-muted-foreground/50 select-none">
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="rounded-lg border border-border px-3 py-1.5 font-medium text-foreground transition-colors hover:bg-muted"
    >
      {label}
    </Link>
  );
}
