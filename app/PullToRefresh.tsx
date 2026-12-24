"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Pull down from the top of the page to reload. Home-screen apps on iPhone have no browser refresh button.
export default function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> | void }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  const latest = useRef(onRefresh);
  useEffect(() => { latest.current = onRefresh; });

  // layout effect: it must be listening as soon as the page shows, or a quick first pull is missed
  useLayoutEffect(() => {
    const THRESHOLD = 70;
    const down = (e: TouchEvent) => { start.current = window.scrollY <= 0 && e.touches.length === 1 && !(e.target as Element).closest?.('[role="dialog"]') ? e.touches[0].clientY : null; };
    const move = (e: TouchEvent) => {
      if (start.current === null) return;
      const d = e.touches[0].clientY - start.current;
      if (d <= 0 || window.scrollY > 0) { start.current = null; setPull(0); return; }
      setPull(Math.min(d / 2, THRESHOLD + 20));
    };
    const up = async () => {
      const pulled = start.current !== null;
      start.current = null;
      setPull((p) => { if (pulled && p >= THRESHOLD / 2) { setBusy(true); Promise.resolve(latest.current()).finally(() => setBusy(false)); } return 0; });
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", up);
    return () => { window.removeEventListener("touchstart", down); window.removeEventListener("touchmove", move); window.removeEventListener("touchend", up); window.removeEventListener("touchcancel", up); };
  }, []);

  if (!pull && !busy) return null;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-0 z-20 flex justify-center pt-2 text-sm">
      <span className="rounded-full bg-primary px-3 py-1 text-on-primary shadow">{busy ? "Refreshing…" : pull >= 35 ? "Release to refresh" : "Pull to refresh"}</span>
    </div>
  );
}
