export const CATEGORIES = [
  ["food", "🍽️ Food"], ["drinks", "🍹 Drinks"], ["groceries", "🛒 Groceries"], ["transport", "🚕 Transport"],
  ["stay", "🏨 Stay"], ["activities", "🎟️ Activities"], ["shopping", "🛍️ Shopping"], ["other", "📦 Other"],
] as const;
export type Category = (typeof CATEGORIES)[number][0];
export const categoryLabel = (c: string) => CATEGORIES.find(([k]) => k === c)?.[1] ?? "📦 Other";
