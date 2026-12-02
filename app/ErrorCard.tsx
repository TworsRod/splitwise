import Link from "next/link";

// Says what went wrong and what to do next, with a retry when trying again could help.
export default function ErrorCard({ title, hint, onRetry, home }: { title: string; hint?: string; onRetry?: () => void; home?: boolean }) {
  return (
    <div role="alert" className="space-y-3 rounded-2xl bg-surface p-6 text-center shadow-sm">
      <p className="text-lg font-semibold">{title}</p>
      {hint && <p className="text-sm text-subtle">{hint}</p>}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onRetry && <button onClick={onRetry} className="min-h-[44px] rounded-xl bg-primary px-5 font-semibold text-on-primary">Try again</button>}
        {home && <Link href="/" className="inline-flex min-h-[44px] items-center rounded-xl border px-5">Back to my trips</Link>}
      </div>
    </div>
  );
}
