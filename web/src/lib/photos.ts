import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { useEffect, useState } from "react";
import { storage } from "../firebase";

/** Shrinks a camera photo to a reasonable JPEG before upload (tablet photos are huge). */
export async function compressImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not process photo"))), "image/jpeg", quality),
  );
}

export async function uploadChorePhoto(familyId: string, instanceId: string, file: File, who: string): Promise<string> {
  const blob = await compressImage(file);
  const path = `families/${familyId}/instances/${instanceId}/${who}-${Date.now()}.jpg`;
  await uploadBytes(ref(storage, path), blob, { contentType: "image/jpeg" });
  return path;
}

const urlCache = new Map<string, string>();

export function usePhotoUrl(path: string | undefined): string | undefined {
  const [url, setUrl] = useState(path ? urlCache.get(path) : undefined);
  useEffect(() => {
    if (!path) return;
    if (urlCache.has(path)) {
      setUrl(urlCache.get(path));
      return;
    }
    let cancelled = false;
    getDownloadURL(ref(storage, path))
      .then((u) => {
        urlCache.set(path, u);
        if (!cancelled) setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [path]);
  return url;
}
