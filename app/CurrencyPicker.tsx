"use client";
import { useMemo, useState } from "react";
import { allCurrencies, flagOf, searchCurrencies, currencyName } from "@/lib/currencies";
import Sheet from "./Sheet";

const recents = (): string[] => { try { return JSON.parse(localStorage.getItem("recentCurrencies") ?? "[]"); } catch { return []; } };

// A button that shows the chosen currency; tapping opens a searchable list (code, name, flag).
// `pinned` are the currencies of this trip (destination and home), shown first.
export default function CurrencyPicker({ value, onChange, pinned = [], label = "Currency", allowNone }: {
  value: string; onChange: (c: string) => void; pinned?: string[]; label?: string; allowNone?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const top = useMemo(() => {
    if (!open) return [];
    const codes = [...new Set([...pinned, ...recents()])].filter(Boolean);
    return allCurrencies().filter((c) => codes.includes(c.code)).sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
  }, [open, pinned]);
  const found = useMemo(() => (open ? searchCurrencies(q) : []), [open, q]);

  function pick(code: string) {
    if (code) try { localStorage.setItem("recentCurrencies", JSON.stringify([code, ...recents().filter((c) => c !== code)].slice(0, 5))); } catch { /* optional */ }
    onChange(code); setOpen(false); setQ("");
  }
  const row = (c: { code: string; name: string; flag: string }) => (
    <li key={c.code}>
      <button type="button" onClick={() => pick(c.code)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${c.code === value ? "bg-muted font-semibold" : ""}`}>
        <span className="text-2xl" aria-hidden>{c.flag}</span>
        <span className="flex-1"><span className="block">{c.code}</span><span className="block text-sm text-subtle">{c.name}</span></span>
        {c.code === value && <span aria-hidden>✓</span>}
      </button>
    </li>
  );

  return (
    <>
      <button type="button" aria-label={`${label}: ${value || "none"}. Change`} onClick={() => setOpen(true)}
        className="flex min-h-[44px] items-center gap-2 rounded-xl border bg-input-bg px-3 font-medium">
        <span className="text-xl" aria-hidden>{value ? flagOf(value) : "🌐"}</span>{value || "None"}<span className="text-xs opacity-50" aria-hidden>▾</span>
      </button>
      {open && (
        <Sheet title={label} onClose={() => setOpen(false)} tall>
          <input autoFocus type="search" aria-label="Search currencies" placeholder="Search by code or name, e.g. dong" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key !== "Enter") return; e.preventDefault(); if (q && found[0]) pick(found[0].code); }}
            className="mb-3 w-full rounded-xl border p-3" />
          <ul>
            {allowNone && !q && <li><button type="button" onClick={() => pick("")} className="w-full rounded-xl px-3 py-2.5 text-left text-subtle">{allowNone}</button></li>}
            {!q && top.length > 0 && <li className="px-3 pb-1 pt-2 text-sm font-medium text-subtle">For this trip</li>}
            {!q && top.map(row)}
            {!q && <li className="px-3 pb-1 pt-3 text-sm font-medium text-subtle">All currencies</li>}
            {found.map(row)}
            {found.length === 0 && <li className="px-3 py-6 text-center text-subtle">No currency matches &quot;{q}&quot;. Try the 3-letter code.</li>}
          </ul>
          <p className="sr-only">{currencyName(value)}</p>
        </Sheet>
      )}
    </>
  );
}
