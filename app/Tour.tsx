"use client";
import { useEffect, useState } from "react";

const STEPS = [
  ["Start or join a trip", "Make a trip, then share its invite link or QR code. Friends open it and pick their name."],
  ["Add expenses as you go", "Tap the + at the bottom, then say who paid and who shared it. It works with no signal and sends when you're back online."],
  ["Settle up at the end", "Balances update for everyone as you add things. Settle up shows the fewest payments that clear it all."],
];

// Three short cards for someone new. It shows once, only in the first couple of visits, and never comes back after Skip or Got it.
export default function Tour({ from = 0 }: { from?: number }) { // from: inside a trip, "start a trip" is already done
  const [step, setStep] = useState<number | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { try { setStep(!localStorage.getItem("tour:done") && Number(localStorage.getItem("opens") ?? 0) < 3 ? from : null); } catch { /* private mode: no tour */ } }, [from]);
  if (step === null) return null;
  const done = () => { setStep(null); try { localStorage.setItem("tour:done", "1"); } catch { /* optional */ } };
  const last = step === STEPS.length - 1;
  return (
    <section aria-label="Quick tour" className="space-y-2 rounded-2xl border border-primary bg-surface p-4 shadow-sm">
      <p className="text-xs text-subtle">Quick tour · {step + 1} of {STEPS.length}</p>
      <h2 className="text-lg font-bold">{STEPS[step][0]}</h2>
      <p className="text-sm">{STEPS[step][1]}</p>
      <div className="flex items-center justify-between pt-1">
        <button className="min-h-[44px] px-2 text-sm underline" onClick={done}>Skip</button>
        <button className="min-h-[44px] rounded-xl bg-primary px-5 font-semibold text-on-primary" onClick={() => (last ? done() : setStep(step + 1))}>{last ? "Got it" : "Continue"}</button>
      </div>
    </section>
  );
}
