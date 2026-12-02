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
export const categoryLabel = (c: string) => CATEGORIES.find(([k]) => k === c)?.[1] ?? "📦 Other";
