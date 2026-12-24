import { breakdown } from "@/lib/money";
import { dayLabel, toMoney } from "@/lib/expenseView";
import { fmt } from "@/lib/format";
import type { ExpenseRow, SettlementRow } from "@/lib/types";

// The expenses and payments that add up to one person's balance.
export default function Why({ member, you, expenses, settlements, balance, name, cur }: {
  member: string; you: boolean; expenses: ExpenseRow[]; settlements: SettlementRow[]; balance: number; name: (id: string) => string; cur: string;
}) {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA"); // the phone's date, not UTC
  const rows = breakdown(member, expenses.map((x) => ({ ...toMoney(x), x })), settlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents, s })));
  const dated = rows.map((r) => ({ r, on: r.expense ? r.expense.x.spent_on : day(r.payment.s.created_at) })).sort((a, b) => b.on.localeCompare(a.on));
  const signed = (c: number) => <span className={`shrink-0 font-semibold tabular-nums ${c > 0 ? "text-positive" : c < 0 ? "text-negative" : ""}`}>{c > 0 ? "+" : c < 0 ? "\u2212" : ""}{fmt(Math.abs(c), cur)}</span>;
  if (dated.length === 0) return <p className="text-sm text-subtle">No expenses or payments yet.</p>;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-subtle">Plus counts in {you ? "your" : "their"} favour, minus against. Everything below adds up to {signed(balance)}.</p>
      <ul className="divide-y divide-line">
        {dated.map(({ r, on }, i) => (
          <li key={i} className="flex items-start justify-between gap-3 py-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-medium">{r.expense ? r.expense.x.description : r.payment.from === member ? `${you ? "You" : name(member)} paid ${name(r.payment.to)}` : `${name(r.payment.from)} paid ${you ? "you" : name(member)}`}</span>
              <span className="block text-subtle">{dayLabel(on)}{r.expense
                ? ` · ${[r.paid ? `${you ? "you" : "they"} paid ${fmt(r.paid, cur)}` : "", r.share ? `${you ? "your" : "their"} share ${fmt(r.share, cur)}` : ""].filter(Boolean).join(", ")}`
                : " · payment"}{(r.expense ? r.expense.x.id : r.payment.s.id).startsWith("pending:") && " · waiting to sync"}</span>
            </span>
            {signed(r.cents)}
          </li>
        ))}
      </ul>
    </div>
  );
}
