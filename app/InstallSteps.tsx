"use client";
import { useEffect, useState } from "react";

// iPhone and iPad in the browser only: how to put the app on the Home Screen. Nothing once it's there.
// With onClose it shows open (just after joining), without it it waits to be tapped (on the invite page).
export default function InstallSteps({ onClose }: { onClose?: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installed = (navigator as { standalone?: boolean }).standalone || matchMedia("(display-mode: standalone)").matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows
    setShow(ios && !installed);
  }, []);
  if (!show) return null;
  const steps = (
    <ol className="mt-2 list-decimal space-y-1 pl-5">
      <li>Tap the Share button (the square with an arrow).</li>
      <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      <li>Open it from your Home Screen and sign in once more with the same email.</li>
    </ol>
  );
  return onClose ? (
    <section aria-label="Add to Home Screen" className="rounded-2xl border border-primary bg-surface p-4 text-sm shadow-sm">
      <p className="font-semibold">Keep the app on your Home Screen</p>
      {steps}
      <button type="button" className="mt-2 min-h-[44px] rounded-xl border px-4 font-medium" onClick={onClose}>Done</button>
    </section>
  ) : (
    <details className="rounded-2xl bg-surface p-4 text-sm shadow-sm">
      <summary className="font-semibold">On an iPhone? Add the app to your Home Screen</summary>
      {steps}
    </details>
  );
}
