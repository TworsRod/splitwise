"use client";
import { useEffect, useState } from "react";
import { getTheme, setTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string }[] = [{ value: "auto", label: "Auto" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }];

export default function ThemePicker() {
  const [t, setT] = useState<Theme>("auto");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { setT(getTheme()); }, []);
  return (
    <div role="radiogroup" aria-label="Theme" className="flex items-center gap-2 text-sm">
      <span className="text-subtle">Theme</span>
      <div className="flex rounded-xl bg-muted p-1">
        {OPTIONS.map((o) => (
          <button key={o.value} role="radio" aria-checked={t === o.value} onClick={() => { setT(o.value); setTheme(o.value); }}
            className={`min-h-[36px] rounded-lg px-3 ${t === o.value ? "bg-surface font-semibold shadow-sm" : "text-subtle"}`}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}
