"use client";
import { useEffect, useState } from "react";

export default function RegisterSW() {
  const [update, setUpdate] = useState(false);
  useEffect(() => {
    try { if (!sessionStorage.getItem("counted")) { sessionStorage.setItem("counted", "1"); localStorage.setItem("opens", String(Number(localStorage.getItem("opens") ?? 0) + 1)); } } catch { /* tips just stay hidden */ }
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {}); // look for a new version every time the app opens
    // once the worker is running, hand it this page and the files it used, so opening the app with no signal works from the first visit
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((reg) => {
        const urls = [location.href, ...performance.getEntriesByType("resource").map((e) => e.name)];
        reg.active?.postMessage({ type: "warm", urls });
      }).catch(() => {});
      // a new worker taking over an app that is already open means a new version is out
      if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", () => setUpdate(true), { once: true });
    }
  }, []);
  if (!update) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-foreground px-4 py-3 text-sm text-background shadow-lg">
      <span>A new version is ready.</span>
      <button onClick={() => location.reload()} className="min-h-[36px] rounded-xl bg-background px-3 font-semibold text-foreground">Refresh</button>
    </div>
  );
}
