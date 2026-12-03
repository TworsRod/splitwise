"use client";
import { useEffect, useRef, useState } from "react";
import Money from "./Money";

// The one bit of motion that carries meaning: when a balance changes (a payment is recorded), the number settles to its new value.
export default function CountUp({ cents, cur, className = "" }: { cents: number; cur: string; className?: string }) {
  const [shown, setShown] = useState(cents);
  const from = useRef(cents);
  useEffect(() => {
    const start = from.current;
    if (start === cents || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { from.current = cents; setShown(cents); return; } // eslint-disable-line react-hooks/set-state-in-effect -- syncing to the new value
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 450), e = 1 - (1 - k) ** 3;
      const v = Math.round(start + (cents - start) * e);
      from.current = v; setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cents]);
  return <Money cents={shown} cur={cur} className={className} />;
}
