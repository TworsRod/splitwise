"use client";
import { useEffect, useState } from "react";

// A tip that shows until it's dismissed once, then never again on this phone.
export default function Hint({ id, children }: { id: string; children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { try { setShow(!localStorage.getItem(`hint:${id}`)); } catch { /* private mode: no tips */ } }, [id]);
  if (!show) return null;
  const dismiss = () => { setShow(false); try { localStorage.setItem(`hint:${id}`, "1"); } catch { /* optional */ } };
  return (
    <div role="note" className="flex items-center gap-3 rounded-2xl bg-notice p-3 text-sm text-notice-fg">
      <span className="flex-1">{children}</span>
      <button onClick={dismiss} className="min-h-[44px] rounded-xl px-3 font-semibold underline">Got it</button>
    </div>
  );
}
