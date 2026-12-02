import { fmt } from "@/lib/format";

// Three numbers side by side: what you owe, what you are owed, and the net.
export default function SummaryStrip({ owe, owed, cur }: { owe: number; owed: number; cur: string }) {
  const net = owed - owe;
  const cell = "flex-1 px-2 py-3 text-center";
  return (
    <div className="flex divide-x divide-line rounded-2xl bg-surface shadow-sm" role="group" aria-label={`Summary in ${cur}`}>
      <div className={cell}><p className="text-xs text-subtle">you owe</p><p className={`font-semibold tabular-nums ${owe ? "text-negative" : "text-subtle"}`}>{fmt(owe, cur)}</p></div>
      <div className={cell}><p className="text-xs text-subtle">you are owed</p><p className={`font-semibold tabular-nums ${owed ? "text-positive" : "text-subtle"}`}>{fmt(owed, cur)}</p></div>
      <div className={cell}><p className="text-xs text-subtle">total balance</p><p className={`font-semibold tabular-nums ${net > 0 ? "text-positive" : net < 0 ? "text-negative" : "text-subtle"}`}>{net < 0 ? "-" : ""}{fmt(Math.abs(net), cur)}</p></div>
    </div>
  );
}
