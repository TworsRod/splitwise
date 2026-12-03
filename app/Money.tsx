import { moneyParts } from "@/lib/format";

// An amount with the currency small beside a larger number, so figures line up and the eye lands on the number.
export default function Money({ cents, cur, signed, className = "" }: { cents: number; cur: string; signed?: boolean; className?: string }) {
  const m = moneyParts(cents, cur, signed);
  return <span className={`whitespace-nowrap tabular-nums ${className}`}><span className="mr-1 text-[.65em] font-medium">{m.cur}</span>{m.num}</span>;
}
