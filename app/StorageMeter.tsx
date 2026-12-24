"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const LIMIT = 1_000_000_000; // the free plan's 1 GB of file storage, shared by every trip in the project
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.max(0.1, b / 1e6).toFixed(1)} MB`);

// How full the free receipt-photo storage is. Stays hidden if the number can't be read (e.g. before the SQL for it has been run).
export default function StorageMeter() {
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => { supabase.rpc("receipt_storage_bytes").then(({ data, error }) => { if (!error && data != null) setBytes(Number(data)); }); }, []);
  if (bytes === null) return null;
  const pct = Math.min(100, (bytes / LIMIT) * 100);
  const warn = pct >= 80;
  return (
    <div className="space-y-1 rounded-xl border p-3 text-sm">
      <div className="flex justify-between"><span className="font-semibold">Receipt photo storage</span><span className={`tabular-nums ${warn ? "text-negative" : ""}`}>{size(bytes)} of 1 GB</span></div>
      <div className="h-2 rounded-xl bg-muted-strong" role="img" aria-label={`${Math.round(pct)}% of the free storage used`}><div className={`h-2 rounded-xl ${warn ? "bg-negative" : "bg-primary"}`} style={{ width: `${pct}%` }} /></div>
      {warn && <p className="text-negative">Nearly full: the free plan stops taking new photos at 1 GB. Delete expenses whose photos you don&apos;t need; 90 days later, &quot;Delete unused photos&quot; under that trip&apos;s Receipt photos frees the space.</p>}
    </div>
  );
}
