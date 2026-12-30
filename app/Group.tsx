// One row on the More tab that opens to show its settings, so the tab isn't one long stack.
export default function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl bg-surface shadow-sm">
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-2 px-4 font-semibold">
        {title}<span className="opacity-40 transition-transform group-open:rotate-90" aria-hidden>›</span>
      </summary>
      <div className="space-y-4 border-t px-4 py-4 text-sm">{children}</div>
    </details>
  );
}
