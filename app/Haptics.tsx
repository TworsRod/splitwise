"use client";
import { useEffect } from "react";
import { haptic } from "@/lib/haptics";

// Press feedback and a tap buzz for every button, link and tab (same approach as the Expense Logger app):
// a "pressed" class dips the element on touch and stays at least 120ms, so even a quick tap is seen.
// Buttons marked data-haptic="strong" (save, mark paid) buzz twice.
export default function Haptics() {
  useEffect(() => {
    const sel = "button, a[href], summary";
    const down = (e: Event) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(sel);
      if (!el || (el as HTMLButtonElement).disabled) return;
      el.classList.add("pressed");
      const t0 = Date.now();
      const end = () => {
        document.removeEventListener("pointerup", end); document.removeEventListener("pointercancel", end);
        setTimeout(() => el.classList.remove("pressed"), Math.max(0, 120 - (Date.now() - t0)));
      };
      document.addEventListener("pointerup", end); document.addEventListener("pointercancel", end);
    };
    const click = (e: Event) => {
      const t = (e.target as HTMLElement | null)?.closest<HTMLElement>("button:not(:disabled), a[href], summary");
      if (t) haptic(t.dataset.haptic === "strong" ? 2 : 1);
    };
    const noop = () => {}; // lets :active work on older iPhones
    document.addEventListener("touchstart", noop, { passive: true });
    document.addEventListener("pointerdown", down, { passive: true });
    document.addEventListener("click", click, true);
    return () => { document.removeEventListener("touchstart", noop); document.removeEventListener("pointerdown", down); document.removeEventListener("click", click, true); };
  }, []);
  return null;
}
