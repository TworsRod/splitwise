"use client";
import { useEffect } from "react";

export default function RegisterSW() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {}); // look for a new version every time the app opens
    // once the worker is running, hand it this page and the files it used, so opening the app with no signal works from the first visit
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((reg) => {
        const urls = [location.href, ...performance.getEntriesByType("resource").map((e) => e.name)];
        reg.active?.postMessage({ type: "warm", urls });
      }).catch(() => {});
    }
  }, []);
  return null;
}
