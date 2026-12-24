"use client";
import { useCallback, useRef, useState } from "react";
import Sheet from "./Sheet";

type Ask = { message: string; yes: string; danger?: boolean };

// Replaces the browser's confirm() pop-up with the app's own bottom sheet.
// Use: const [ask, dialog] = useConfirm(); ... if (!(await ask("Sure?", "Remove"))) return; ... and render {dialog} once.
export function useConfirm(): [(message: string, yes?: string, danger?: boolean) => Promise<boolean>, React.ReactNode] {
  const [q, setQ] = useState<Ask | null>(null);
  const done = useRef<((ok: boolean) => void) | null>(null);
  const ask = useCallback((message: string, yes = "Yes", danger = true) => new Promise<boolean>((res) => { done.current = res; setQ({ message, yes, danger }); }), []);
  const close = (ok: boolean) => { done.current?.(ok); done.current = null; setQ(null); };
  const dialog = q && (
    <Sheet title="Are you sure?" onClose={() => close(false)}>
      <p className="mb-4 text-sm [overflow-wrap:anywhere]">{q.message}</p>
      <div className="flex gap-2">
        <button onClick={() => close(false)} className="min-h-[44px] flex-1 rounded-xl border">Cancel</button>
        <button onClick={() => close(true)} className={`min-h-[44px] flex-1 rounded-xl font-semibold ${q.danger ? "bg-negative text-on-negative" : "bg-primary text-on-primary"}`}>{q.yes}</button>
      </div>
    </Sheet>
  );
  return [ask, dialog];
}
