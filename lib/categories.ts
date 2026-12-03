export const CATEGORIES = [
  ["food", "🍽️ Food"], ["drinks", "🍹 Drinks"], ["groceries", "🛒 Groceries"], ["transport", "🚕 Transport"],
  ["stay", "🏨 Stay"], ["activities", "🎟️ Activities"], ["shopping", "🛍️ Shopping"], ["other", "📦 Other"],
] as const;
// What people usually call each kind of spending: tapping a category offers these as one-tap titles.
export const QUICK: Record<string, string[]> = {
  food: ["Breakfast", "Lunch", "Dinner", "Snacks", "Street food", "Dessert"],
  drinks: ["Coffee", "Bubble tea", "Beer", "Cocktails", "Water"],
  groceries: ["Groceries", "Supermarket", "Convenience store"],
  transport: ["Taxi", "Grab", "Metro", "Bus", "Flight", "Train"],
  stay: ["Hotel", "Airbnb", "Hostel", "Deposit"],
  activities: ["Tickets", "Tour", "Entry fee", "Massage"],
  shopping: ["Souvenirs", "Clothes", "Gifts"],
  other: ["Tip", "SIM card", "Fees", "Laundry"],
};
export type Category = (typeof CATEGORIES)[number][0];

// The trip's own categories (for example "🎁 Gifts"). The trip page sets them once it has loaded the trip.
export type CustomCategory = { k: string; l: string };
let custom: CustomCategory[] = [];
export const parseCustom = (v: unknown): CustomCategory[] =>
  Array.isArray(v) ? v.filter((x): x is CustomCategory => !!x && typeof x.k === "string" && /^c_[a-z0-9]{1,12}$/.test(x.k) && typeof x.l === "string" && x.l.trim() !== "").slice(0, 12) : [];
export const setCustomCategories = (v: unknown) => { custom = parseCustom(v); };
// built-ins, then the trip's own, with "Other" always last
export const allCategories = (): [string, string][] => [...CATEGORIES.slice(0, -1).map(([k, l]) => [k, l] as [string, string]), ...custom.map((c) => [c.k, c.l] as [string, string]), [...CATEGORIES[CATEGORIES.length - 1]]];
export const categoryLabel = (c: string) => allCategories().find(([k]) => k === c)?.[1] ?? "📦 Other";
export const newCategoryKey = () => "c_" + Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, "x");

// "🍽️ Food" -> the emoji and the name. The built-in categories are drawn with line icons instead of their emoji (see CatIcon).
export const categoryName = (c: string) => categoryLabel(c).split(" ").slice(1).join(" ") || categoryLabel(c);
export const categoryEmoji = (c: string) => (c.startsWith("c_") ? categoryLabel(c).split(" ")[0] : null);
