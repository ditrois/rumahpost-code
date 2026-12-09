"use client";

import { useRef, useState } from "react";

import { createAudio } from "@/actions/audio";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ACCEPTED_TYPES = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav"];

// Local demo mode: NEXT_PUBLIC_CLOUDINARY_BASE_URL reroutes browser uploads
// to the dev mock (/api/cloudinary-mock). Unset = real Cloudinary API.
const CLOUDINARY_UPLOAD_BASE =
  process.env.NEXT_PUBLIC_CLOUDINARY_BASE_URL || "https://api.cloudinary.com";

interface SignResponse {
  signature: string;
  timestamp: number;
  apiKey: string;
  cloudName: string;
  folder: string;
}

interface CloudinaryUploadResponse {
  secure_url: string;
}

/**
 * Uploads through the shared /api/uploads/sign flow into the admin-only
 * `audio/` folder. Cloudinary files audio formats under the `video`
 * resource type, so the direct-upload endpoint is `.../video/upload`
 * (unlike the `image/upload` listing photos use).
 */
async function uploadAudioToCloudinary(file: File): Promise<string> {
  const signResponse = await fetch("/api/uploads/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder: "audio/tracks" }),
  });
  if (!signResponse.ok) throw new Error("Gagal menyiapkan unggahan audio.");
  const sign = (await signResponse.json()) as SignResponse;

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", sign.apiKey);
  formData.append("timestamp", String(sign.timestamp));
  formData.append("signature", sign.signature);
  formData.append("folder", sign.folder);

  const uploadResponse = await fetch(
    `${CLOUDINARY_UPLOAD_BASE}/v1_1/${sign.cloudName}/video/upload`,
    { method: "POST", body: formData },
  );
  if (!uploadResponse.ok) throw new Error("Gagal mengunggah audio.");
  const uploaded = (await uploadResponse.json()) as CloudinaryUploadResponse;
  return uploaded.secure_url;
}

export function AudioUploadForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);

    if (!name.trim() || !category.trim()) {
      setError("Nama dan kategori wajib diisi.");
      return;
    }
    if (!file) {
      setError("Pilih berkas audio terlebih dahulu.");
      return;
    }
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Format berkas harus MP3 atau WAV.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Ukuran berkas maksimal 20 MB.");
      return;
    }

    setUploading(true);
    try {
      const fileUrl = await uploadAudioToCloudinary(file);
      const result = await createAudio({
        name: name.trim(),
        category: category.trim(),
        fileUrl,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
      setName("");
      setCategory("");
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Gagal mengunggah audio.",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <h2 className="text-base font-bold tracking-tight text-foreground">
        Tambah Trek
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="audio-name">Nama Trek</Label>
          <Input
            id="audio-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="mis. Upbeat Corporate"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="audio-category">Kategori</Label>
          <Input
            id="audio-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="mis. upbeat"
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="audio-file">Berkas Audio</Label>
        <input
          ref={inputRef}
          id="audio-file"
          type="file"
          accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-medium"
        />
        <span className="text-xs text-muted-foreground">
          MP3/WAV, maks. 20 MB.
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={uploading}>
          {uploading ? "Mengunggah..." : "Tambah Trek"}
        </Button>
        {saved && (
          <span className="text-sm font-semibold text-success">
            Tersimpan.
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
