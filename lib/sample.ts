// The made-up trip behind "Try a sample trip". Shaped like a backup file, so it is created the same way a restore is.
import type { Backup } from "./restore";

const VND = 0.000053;
// title, day in 2026, who paid, category, currency, amount, rate, split type, each person's share in SGD cents
const rows: [string, string, number, string, string, number, number, string, number[]][] = [
  ["Flights SGN to HAN", "11-24", 0, "transport", "SGD", 118000, 1, "equal", [23600, 23600, 23600, 23600, 23600]],
  ["Grab from airport", "11-24", 1, "transport", "VND", 350000, VND, "equal", [371, 371, 371, 371, 371]],
  ["Hotel Old Quarter (4 nights)", "11-24", 0, "stay", "SGD", 104000, 1, "exact", [24000, 20000, 20000, 20000, 20000]],
  ["Welcome pho dinner", "11-24", 2, "food", "VND", 1250000, VND, "equal", [1325, 1325, 1325, 1325, 1325]],
  ["Egg coffee", "11-25", 3, "drinks", "VND", 280000, VND, "equal", [495, 0, 0, 495, 494]],
  ["Old Quarter walking tour", "11-25", 4, "activities", "VND", 1500000, VND, "equal", [1590, 1590, 1590, 1590, 1590]],
  ["Banh mi lunch", "11-25", 1, "food", "VND", 420000, VND, "equal", [446, 445, 445, 445, 445]],
  ["Water puppet show tickets", "11-25", 0, "activities", "VND", 1000000, VND, "shares", [2120, 1060, 1060, 1060, 0]],
  ["BBQ dinner", "11-25", 0, "food", "VND", 1632000, VND, "exact", [1889, 1401, 1949, 1462, 1949]],
  ["Ha Long Bay cruise", "11-26", 0, "activities", "USD", 42000, 1.34, "equal", [11256, 11256, 11256, 11256, 11256]],
  ["Cruise lunch and drinks", "11-26", 2, "food", "USD", 8550, 1.34, "equal", [2292, 2292, 2291, 2291, 2291]],
  ["Souvenir shop", "11-26", 3, "shopping", "VND", 780000, VND, "equal", [0, 2067, 0, 2067, 0]],
  ["Train to Ninh Binh", "11-27", 4, "transport", "VND", 1800000, VND, "equal", [1908, 1908, 1908, 1908, 1908]],
  ["Trang An boat ride", "11-27", 1, "activities", "VND", 600000, VND, "equal", [636, 636, 636, 636, 636]],
  ["7-Eleven snacks", "11-27", 2, "groceries", "VND", 310000, VND, "equal", [329, 329, 329, 328, 328]],
  ["Hotel Ninh Binh (1 night)", "11-28", 3, "stay", "VND", 2200000, VND, "equal", [2332, 2332, 2332, 2332, 2332]],
  ["Late-night street food", "11-28", 4, "food", "VND", 230000, VND, "equal", [610, 0, 0, 0, 609]],
  ["Bangkok layover meal", "11-28", 0, "food", "THB", 125000, 0.0386, "equal", [2413, 2412, 0, 0, 0]],
  ["Massage", "11-29", 1, "activities", "VND", 1600000, VND, "equal", [0, 2827, 0, 2827, 2826]],
  ["Homestay in Mai Chau", "11-29", 2, "stay", "VND", 14000000, VND, "equal", [14840, 14840, 14840, 14840, 14840]],
  ["Farewell rooftop dinner", "11-29", 0, "food", "SGD", 21540, 1, "equal", [4308, 4308, 4308, 4308, 4308]],
  ["Grab to airport", "11-30", 4, "transport", "VND", 400000, VND, "equal", [424, 424, 424, 424, 424]],
  ["Cooking class", "11-30", 3, "activities", "VND", 7500000, VND, "equal", [7950, 7950, 7950, 7950, 7950]],
  ["Coffee beans to take home", "11-30", 2, "shopping", "VND", 950000, VND, "percent", [2014, 1511, 1510, 0, 0]],
];

export function sampleBackup(myName: string): Backup {
  const friends = ["Ana", "Ben", "Chloe", "Dev"];
  const mine = myName.trim() && !friends.some((f) => f.toLowerCase() === myName.trim().toLowerCase()) ? myName.trim() : "Me";
  return {
    trips: [{ id: "sample", name: "Sample trip", currency: "SGD", local_currency: "VND", budget_cents: 450000, emoji: "🦄", hue: 190 }],
    members: [mine, ...friends].map((name, i) => ({ id: `m${i}`, trip_id: "sample", name })),
    expenses: rows.map(([description, day, by, category, currency, amount, rate, mode, shares]) => ({
      trip_id: "sample", description, spent_on: `2026-${day}`, paid_by: `m${by}`, category, currency, amount_cents: amount, rate, split_mode: mode,
      amount_trip_cents: shares.reduce((a, b) => a + b, 0),
      expense_shares: shares.map((cents, i) => ({ member_id: `m${i}`, cents })).filter((s) => s.cents),
    })),
    settlements: [["m2", "m0", 10000], ["m3", "m0", 5000], ["m1", "m2", 5000]].map(([from_member, to_member, cents]) => ({ trip_id: "sample", from_member, to_member, cents })),
  };
}
