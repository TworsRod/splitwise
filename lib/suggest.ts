// Quick picks and auto-suggest for the "What for?" field, learned from what has been typed before.
export type Hist = { d: string; c: string; n: number };

/** Count past descriptions (case-insensitive), keeping the last-used category of each. */
export function buildHistory(rows: { description: string; category: string }[], stored: Hist[] = []): Hist[] {
  const map = new Map<string, Hist>();
  for (const h of stored) map.set(h.d.toLowerCase(), { ...h });
  for (const r of rows) {
    const d = r.description.trim();
    if (!d) continue;
    const k = d.toLowerCase();
    const h = map.get(k);
    if (h) { h.n++; h.c = r.category; } else map.set(k, { d, c: r.category, n: 1 });
  }
  return [...map.values()];
}

/** Matches for what is being typed: words starting with it first, then "contains" for 3+ letters; the chosen category's first, then most used. */
export function suggest(q: string, cat: string, hist: Hist[], limit = 5): Hist[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const rank = (h: Hist) => (h.c === cat ? 0 : 1);
  const by = (a: Hist, b: Hist) => rank(a) - rank(b) || b.n - a.n;
  const near: Hist[] = [], inside: Hist[] = [];
  for (const h of hist) {
    const d = h.d.toLowerCase();
    if (d === s) continue;
    if (d.startsWith(s) || d.split(/[\s-]+/).some((w) => w.startsWith(s))) near.push(h);
    else if (s.length >= 3 && d.includes(s)) inside.push(h);
  }
  return [...near.sort(by), ...inside.sort(by)].slice(0, limit);
}

/** Chips shown after picking a category: what this group usually calls it, topped up with sensible defaults. */
export function quickPicks(cat: string, hist: Hist[], defaults: string[], limit = 6): string[] {
  const own = hist.filter((h) => h.c === cat).sort((a, b) => b.n - a.n).map((h) => h.d);
  const seen = new Set<string>();
  return [...own, ...defaults].filter((d) => { const k = d.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}
