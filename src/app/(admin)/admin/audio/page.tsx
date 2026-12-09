import type { Metadata } from "next";

import { AudioRowActions } from "@/app/(admin)/admin/audio/audio-row-actions";
import { AudioUploadForm } from "@/app/(admin)/admin/audio/audio-upload-form";
import { Badge } from "@/components/ui/badge";
import { db } from "@/lib/db";

export const metadata: Metadata = {
  title: "Audio",
};

export default async function AdminAudioPage() {
  const tracks = await db.audio.findMany({ orderBy: { createdAt: "desc" } });

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="font-heading text-2xl font-extrabold tracking-tight">
          Audio
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Musik latar untuk reel yang diposting otomatis. Trek nonaktif tidak
          akan dipilih untuk render baru.
        </p>
      </div>

      <AudioUploadForm />

      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              <th className="px-4 py-3 font-semibold">Nama</th>
              <th className="px-4 py-3 font-semibold">Kategori</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {tracks.map((track) => (
              <tr key={track.id} className="border-t border-border align-top">
                <td className="px-4 py-3 font-medium">{track.name}</td>
                <td className="px-4 py-3 text-muted-foreground">
                  {track.category}
                </td>
                <td className="px-4 py-3">
                  <Badge variant={track.isActive ? "success" : "muted"}>
                    {track.isActive ? "Aktif" : "Nonaktif"}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <AudioRowActions
                    audioId={track.id}
                    name={track.name}
                    isActive={track.isActive}
                  />
                </td>
              </tr>
            ))}
            {tracks.length === 0 && (
              <tr>
                <td
                  colSpan={4}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  Belum ada trek audio. Tambahkan trek pertama di atas.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
