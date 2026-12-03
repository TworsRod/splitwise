"use client";
import { useEffect, useState } from "react";

// A quiet tip. It waits until the app has been opened a few times, and goes away for good once dismissed.
export default function Hint({ id, children }: { id: string; children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { try { setShow(!localStorage.getItem(`hint:${id}`) && Number(localStorage.getItem("opens") ?? 0) >= 3); } catch { /* private mode: no tips */ } }, [id]);
  if (!show) return null;
  const dismiss = () => { setShow(false); try { localStorage.setItem(`hint:${id}`, "1"); } catch { /* optional */ } };
  return (
    <div role="note" className="flex items-center gap-2 border-l-2 border-primary pl-3 text-sm text-subtle">
      <span className="flex-1">{children}</span>
      <button onClick={dismiss} aria-label="Dismiss tip" className="grid size-11 place-items-center rounded-full text-lg">×</button>
    </div>
  );
}
