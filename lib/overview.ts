// Balances between "me" and each friend, added up across every trip, kept separate per currency
// (a trip's currency is the unit its balances are in). Positive = they owe me.

type M = { id: string; trip_id: string; user_id: string; name: string; is_placeholder: boolean };
type E = { trip_id: string; paid_by: string; shares: { member_id: string; cents: number }[] };
type S = { trip_id: string; from_member: string; to_member: string; cents: number };
type T = { id: string; name: string; currency: string };

export type Overview = Record<string, {
  owedToMe: number; iOwe: number;
  friends: { key: string; name: string; cents: number }[];
  trips: { id: string; name: string; cents: number }[];
}>;

export function overview(myUserId: string, trips: T[], members: M[], expenses: E[], settlements: S[]): Overview {
  const out: Overview = {};
  for (const t of trips) {
    const mine = members.find((m) => m.trip_id === t.id && m.user_id === myUserId);
    if (!mine) continue;
    const byId = new Map(members.filter((m) => m.trip_id === t.id).map((m) => [m.id, m]));
    const net = new Map<string, number>(); // other member id -> they owe me
    const add = (id: string, c: number) => net.set(id, (net.get(id) ?? 0) + c);
    for (const e of expenses.filter((x) => x.trip_id === t.id)) {
      if (e.paid_by === mine.id) {
        for (const s of e.shares) if (s.member_id !== mine.id) add(s.member_id, s.cents);
      } else {
        const my = e.shares.find((s) => s.member_id === mine.id);
        if (my) add(e.paid_by, -my.cents);
      }
    }
    for (const s of settlements.filter((x) => x.trip_id === t.id)) {
      if (s.from_member === mine.id) add(s.to_member, s.cents);
      if (s.to_member === mine.id) add(s.from_member, -s.cents);
    }
    const cur = (out[t.currency] ??= { owedToMe: 0, iOwe: 0, friends: [], trips: [] });
    let tripTotal = 0;
    for (const [id, cents] of net) {
      const m = byId.get(id)!;
      const key = m.is_placeholder ? `n:${m.name.trim().toLowerCase()}` : `u:${m.user_id}`;
      const f = cur.friends.find((x) => x.key === key);
      if (f) f.cents += cents; else cur.friends.push({ key, name: m.name, cents });
      tripTotal += cents;
    }
    cur.trips.push({ id: t.id, name: t.name, cents: tripTotal });
  }
  for (const cur of Object.values(out)) {
    cur.friends = cur.friends.filter((f) => f.cents !== 0).sort((a, b) => b.cents - a.cents);
    cur.owedToMe = cur.friends.filter((f) => f.cents > 0).reduce((a, f) => a + f.cents, 0);
    cur.iOwe = cur.friends.filter((f) => f.cents < 0).reduce((a, f) => a - f.cents, 0);
  }
  return out;
}
