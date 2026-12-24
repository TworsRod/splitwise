"use client";
import { useEffect, useRef, useState } from "react";

// A panel that slides up from the bottom, the way phone apps show a task on top of the page.
export default function Sheet({ title, onClose, children, tall }: { title: string; onClose: () => void; children: React.ReactNode; tall?: boolean }) {
  const [dy, setDy] = useState(0);
  const [from, setFrom] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  // read while rendering: by the time the effect runs, an autoFocus field inside has already taken the focus
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    // keep keyboard focus inside the sheet, and give it back to whatever opened it
    const focusables = () => [...(box.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex]:not([tabindex="-1"])') ?? [])].filter((el) => el.offsetParent !== null);
    const key = (e: KeyboardEvent) => {
      if (box.current?.querySelector('[role="dialog"]')) return; // a sheet opened on top of this one handles the key
      if (e.key === "Escape") { onCloseRef.current(); return; }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (f.length === 0) { e.preventDefault(); return; }
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
    };
    window.addEventListener("keydown", key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; if (opener?.isConnected) opener.focus(); };
  }, [opener]);
  return (
    // m-0: a parent's space-y margin would otherwise lift the sheet off the bottom
    <div className="fixed inset-0 z-50 m-0 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div aria-hidden className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div ref={box} tabIndex={-1} style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: from === null ? "transform .25s ease" : "none" }} className={`relative flex outline-none w-full max-w-md flex-col rounded-t-3xl bg-surface shadow-xl sm:rounded-3xl ${tall ? "h-[94dvh]" : "max-h-[90dvh]"}`}>
        <div className="touch-none px-5 pb-2 pt-2"
          onTouchStart={(t) => { setFrom(t.touches[0].clientY); }}
          onTouchMove={(t) => { if (from !== null) setDy(Math.max(0, t.touches[0].clientY - from)); }}
          onTouchEnd={() => { const far = dy > 100; setFrom(null); if (far) onClose(); else setDy(0); }}>
        <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-strong" aria-hidden />
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-full bg-muted text-lg">✕</button>
        </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}
