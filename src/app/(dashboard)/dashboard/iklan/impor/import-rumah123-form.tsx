"use client";

import { FileArchive, UploadCloud } from "lucide-react";
import { useRef, useState, useTransition } from "react";

import { importRumah123 } from "@/actions/import-rumah123";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MAX_ZIP_BYTES } from "@/lib/import-rumah123/limits";
import type { ImportReport, RowOutcome } from "@/lib/import-rumah123/types";

// Derived from the server's own cap so the two can never disagree — the
// server rejects on MAX_ZIP_BYTES, and telling the agent a different number
// means an upload that looks allowed and then fails.
const MAX_ZIP_MB = Math.floor(MAX_ZIP_BYTES / (1024 * 1024));

const OUTCOME_META: Record<
  RowOutcome,
  { label: string; variant: "success" | "muted" | "destructive" }
> = {
  published: { label: "Diterbitkan", variant: "success" },
  draft: { label: "Draf", variant: "muted" },
  failed: { label: "Gagal", variant: "destructive" },
};

export function ImportRumah123Form() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setError("Pilih file ZIP hasil ekspor Rumah123 terlebih dahulu.");
      return;
    }

    setError(null);
    setReport(null);
    const formData = new FormData();
    formData.append("file", file);

    startTransition(async () => {
      const response = await importRumah123(formData);
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setReport(response.report);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            className="sr-only"
            aria-label="Pilih file ZIP Rumah123"
            onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
          />
          <span className="flex size-11 items-center justify-center rounded-full bg-brand-tint text-brand">
            <UploadCloud className="size-5" />
          </span>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
            Pilih File ZIP
          </Button>
          {fileName ? (
            <span className="flex items-center gap-1.5 text-sm text-foreground">
              <FileArchive className="size-4" />
              {fileName}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              File ZIP hasil ekspor mass-upload Rumah123 (maks. {MAX_ZIP_MB} MB)
            </span>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" disabled={pending} className="self-start">
          {pending ? "Mengimpor..." : "Impor Iklan"}
        </Button>
      </form>

      {report && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="success">{report.summary.published} diterbitkan</Badge>
            <Badge variant="muted">{report.summary.draft} draf</Badge>
            <Badge variant="destructive">{report.summary.failed} gagal</Badge>
            <span className="text-muted-foreground">
              dari {report.summary.totalRows} baris
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="px-3 py-2">Sheet</th>
                  <th className="px-3 py-2">No</th>
                  <th className="px-3 py-2">Judul</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => {
                  const meta = OUTCOME_META[row.outcome];
                  return (
                    <tr key={`${row.sheet}-${row.no}`} className="border-t border-border">
                      <td className="px-3 py-2 whitespace-nowrap capitalize">{row.sheet}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{row.no}</td>
                      <td className="px-3 py-2">{row.title ?? "-"}</td>
                      <td className="px-3 py-2">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{row.reason ?? "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
