import { categoryEmoji } from "@/lib/categories";

// One consistent set of line icons for the built-in categories (emoji look different on every phone).
const PATHS: Record<string, string> = {
  food: "M7 3v7a2 2 0 0 0 4 0V3M9 10v11M17 3c-2 2-3.5 4.5-3.5 7.5 0 1.7 1 2.5 2.5 2.5h1V3M17 13v8",
  drinks: "M5 8h12l-1 11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 8zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M9 3v2.5M13 3v2.5",
  groceries: "M3 4h2.5l2 11h10l2-8H7M10 20h.01M17 20h.01",
  transport: "M4 17v-5l2-5h12l2 5v5H4zM4 12h16M7.5 15h.01M16.5 15h.01M6 17v2M18 17v2",
  stay: "M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7 12h.01",
  activities: "M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8L12 3z",
  shopping: "M6 7h12l1 13H5L6 7zM9 7a3 3 0 0 1 6 0",
  other: "M3 12V4h8l10 10-8 8L3 12zM7.5 8h.01",
};

export default function CatIcon({ k, className = "size-5" }: { k: string; className?: string }) {
  const emoji = categoryEmoji(k);
  if (emoji) return <span aria-hidden className="text-lg leading-none">{emoji}</span>;
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={PATHS[k] ?? PATHS.other} />
    </svg>
  );
}
