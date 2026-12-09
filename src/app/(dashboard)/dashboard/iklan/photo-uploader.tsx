"use client";

import { ImagePlus } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ListingPhotoInput } from "@/lib/validators/listing";

const MAX_PHOTOS = 20;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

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
  public_id: string;
  secure_url: string;
  width: number;
  height: number;
}

async function uploadToCloudinary(
  file: File,
  folder: string,
): Promise<ListingPhotoInput> {
  const signResponse = await fetch("/api/uploads/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder }),
  });
  if (!signResponse.ok) throw new Error("Gagal menyiapkan unggahan foto.");
  const sign = (await signResponse.json()) as SignResponse;

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", sign.apiKey);
  formData.append("timestamp", String(sign.timestamp));
  formData.append("signature", sign.signature);
  formData.append("folder", sign.folder);

  const uploadResponse = await fetch(
    `${CLOUDINARY_UPLOAD_BASE}/v1_1/${sign.cloudName}/image/upload`,
    { method: "POST", body: formData },
  );
  if (!uploadResponse.ok) throw new Error("Gagal mengunggah foto.");
  const uploaded = (await uploadResponse.json()) as CloudinaryUploadResponse;

  return {
    cloudinaryPublicId: uploaded.public_id,
    secureUrl: uploaded.secure_url,
    width: uploaded.width,
    height: uploaded.height,
  };
}

export function PhotoUploader({
  value,
  onChange,
  agentId,
}: {
  value: ListingPhotoInput[];
  onChange: (photos: ListingPhotoInput[]) => void;
  agentId: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    setError(null);
    const files = Array.from(fileList);

    if (value.length + files.length > MAX_PHOTOS) {
      setError(`Maksimal ${MAX_PHOTOS} foto per iklan.`);
      return;
    }
    if (files.some((file) => !ACCEPTED_TYPES.includes(file.type))) {
      setError("Format foto harus JPG, PNG, atau WebP.");
      return;
    }
    if (files.some((file) => file.size > MAX_FILE_BYTES)) {
      setError("Ukuran foto maksimal 10 MB.");
      return;
    }

    setUploading(true);
    try {
      const uploaded: ListingPhotoInput[] = [];
      for (const file of files) {
        uploaded.push(await uploadToCloudinary(file, `listings/${agentId}`));
      }
      onChange([...value, ...uploaded]);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Gagal mengunggah foto.",
      );
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  function makeCover(index: number) {
    if (index === 0) return;
    const next = [...value];
    const [photo] = next.splice(index, 1);
    next.unshift(photo);
    onChange(next);
  }

  function remove(index: number) {
    onChange(value.filter((_, i) => i !== index));
  }

  return (
    <div className="flex flex-col gap-3">
      {value.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {value.map((photo, index) => (
            <li
              key={photo.cloudinaryPublicId}
              className="flex flex-col gap-1.5 rounded-lg border p-2"
            >
              <div className="relative overflow-hidden rounded-md">
                <Image
                  src={photo.secureUrl}
                  alt={`Foto ${index + 1}`}
                  width={200}
                  height={150}
                  unoptimized
                  className="h-24 w-full bg-muted object-cover"
                />
                {index === 0 && (
                  <Badge className="absolute top-1 left-1 shadow-sm">Sampul</Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label={`Naikkan urutan foto ${index + 1}`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  &uarr;
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label={`Turunkan urutan foto ${index + 1}`}
                  disabled={index === value.length - 1}
                  onClick={() => move(index, 1)}
                >
                  &darr;
                </Button>
                {index > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => makeCover(index)}
                  >
                    Jadikan Sampul
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label={`Hapus foto ${index + 1}`}
                  className="text-destructive"
                  onClick={() => remove(index)}
                >
                  Hapus
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="Pilih foto"
          onChange={(event) => handleFiles(event.target.files)}
        />
        <span className="flex size-11 items-center justify-center rounded-full bg-brand-tint text-brand">
          <ImagePlus className="size-5" />
        </span>
        <Button
          type="button"
          variant="outline"
          disabled={uploading || value.length >= MAX_PHOTOS}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? "Mengunggah..." : "Tambah Foto"}
        </Button>
        <span className="text-xs text-muted-foreground">
          {value.length}/{MAX_PHOTOS} foto &middot; JPG/PNG/WebP, maks. 10 MB
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
