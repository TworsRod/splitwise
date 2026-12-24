"use client";
import { useEffect, useState } from "react";

// The receipt photos on the add/edit form: ones already saved on the expense (keep) and new ones picked now (files, 3 in all).
export function useReceiptPhotos(editing: boolean, duplicate: boolean | undefined, oldPaths: string[]) {
  const [keep, setKeep] = useState<string[]>(duplicate ? [] : oldPaths);
  const [files, setFiles] = useState<File[]>([]);
  // a receipt shared into the app from the phone's photo gallery (Android) waits in the service worker's cache until now
  useEffect(() => {
    if (editing || typeof caches === "undefined") return;
    (async () => {
      const c = await caches.open("shared-receipt");
      const hit = await c.match("/r");
      if (!hit) return;
      await c.delete("/r");
      // only a photo shared just now: an old unused one must not end up on a later, unrelated expense
      const at = hit.headers.get("x-shared-at"); // missing when the previous version of the app saved it
      if (at && Date.now() - Number(at) > 600_000) return;
      const blob = await hit.blob();
      setFiles([new File([blob], "shared-receipt.jpg", { type: blob.type || "image/jpeg" })]);
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the form opens
  }, []);
  return { keep, setKeep, files, setFiles };
}
