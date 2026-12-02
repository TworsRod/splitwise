"use client";
import { useEffect, useState } from "react";

// A panel that slides up from the bottom, the way phone apps show a task on top of the page.
export default function Sheet({ title, onClose, children, tall }: { title: string; onClose: () => void; children: React.ReactNode; tall?: boolean }) {
  const [dy, setDy] = useState(0);
  const [from, setFrom] = useState<number | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div aria-hidden className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div style={{ transform: `translateY(${dy}px)`, transition: from === null ? "transform .25s ease" : "none" }} className={`relative flex w-full max-w-md flex-col rounded-t-3xl bg-surface shadow-xl sm:rounded-3xl ${tall ? "h-[94dvh]" : "max-h-[90dvh]"}`}>
        <div className="touch-none px-5 pb-2 pt-2"
          onTouchStart={(t) => { setFrom(t.touches[0].clientY); }}
          onTouchMove={(t) => { if (from !== null) setDy(Math.max(0, t.touches[0].clientY - from)); }}
          onTouchEnd={() => { const far = dy > 100; setFrom(null); if (far) onClose(); else setDy(0); }}>
        <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-strong" aria-hidden />
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-muted text-lg">✕</button>
        </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}
