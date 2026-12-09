"use client";

import { Video } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const ACCEPTED_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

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

async function uploadVideoToCloudinary(
  file: File,
  folder: string,
): Promise<string> {
  const signResponse = await fetch("/api/uploads/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder }),
  });
  if (!signResponse.ok) throw new Error("Gagal menyiapkan unggahan video.");
  const sign = (await signResponse.json()) as SignResponse;

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", sign.apiKey);
  formData.append("timestamp", String(sign.timestamp));
  formData.append("signature", sign.signature);
  formData.append("folder", sign.folder);

  const response = await fetch(
    `${CLOUDINARY_UPLOAD_BASE}/v1_1/${sign.cloudName}/video/upload`,
    { method: "POST", body: formData },
  );
  if (!response.ok) throw new Error("Gagal mengunggah video.");
  return ((await response.json()) as CloudinaryUploadResponse).secure_url;
}

export function VideoUploader({
  value,
  onChange,
  agentId,
}: {
  value: string;
  onChange: (url: string) => void;
  agentId: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Format video harus MP4, WebM, atau MOV.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Ukuran video maksimal 100 MB.");
      return;
    }

    setUploading(true);
    try {
      onChange(
        await uploadVideoToCloudinary(file, `listings/${agentId}/video`),
      );
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Gagal mengunggah video.",
      );
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {value ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
          <video
            src={value}
            controls
            preload="metadata"
            className="max-h-80 w-full rounded-lg bg-black"
          >
            Browser Anda tidak mendukung pemutar video.
          </video>
          <Button type="button" variant="destructive" onClick={() => onChange("")}>
            Hapus Video
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="sr-only"
            aria-label="Pilih video properti"
            onChange={(event) => handleFile(event.target.files?.[0])}
          />
          <span className="flex size-11 items-center justify-center rounded-full bg-brand-tint text-brand">
            <Video className="size-5" aria-hidden />
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? "Mengunggah..." : "Tambah Video"}
          </Button>
          <span className="text-xs text-muted-foreground">
            MP4/WebM/MOV, maks. 100 MB
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
