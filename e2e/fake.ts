// A small in-memory stand-in for Supabase, so end-to-end tests run offline and never touch the real database.
// It mirrors only what the app calls: anonymous/email sign-in, a few table reads, and the RPC functions.
import type { BrowserContext } from "@playwright/test";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
// offline: every request fails, as with no signal. lose: the server does that one call's work but its reply never arrives
export type Fake = { tables: Record<string, Row[]>; rpcCalls: string[]; offline?: boolean; delay?: number; lose?: string; refuse?: string; args?: Record<string, Row>; admin?: string };

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

export function newFake(): Fake {
  return { tables: { trips: [], members: [], expenses: [], settlements: [], expense_comments: [], recurring_expenses: [] }, rpcCalls: [] };
}

// anon=true makes this browser look like a visitor with only a temporary account
export async function installFake(ctx: BrowserContext, fake: Fake, user: { id: string; anon?: boolean }) {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  const T = fake.tables;
  const userRow = { id: user.id, aud: "authenticated", role: "authenticated", is_anonymous: !!user.anon, email: user.anon ? undefined : `${user.id}@test.dev` };

  // the rate lookups: the first source knows every currency in the tests
  await ctx.route("https://cdn.jsdelivr.net/**", (r) => fake.offline ? r.abort() : r.fulfill({ json: { vnd: { sgd: 0.00005 }, eur: { sgd: 1.5 }, usd: { sgd: 1.35 }, sgd: { vnd: 20000 } }, headers: cors }));
  await ctx.route("https://*.currency-api.pages.dev/**", (r) => r.abort());
  await ctx.route("https://api.frankfurter.dev/**", (r) => r.abort());
  await ctx.route("**/mock.supabase.co/**", async (route) => {
    const req = route.request();
    if (fake.offline) return route.abort("internetdisconnected");
    if (fake.delay) await new Promise((r) => setTimeout(r, fake.delay)); // a slow connection
    const url = new URL(req.url());
    let lost = false;
    const json = (b: unknown, status = 200) => lost ? route.abort("connectionreset") : route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

    if (url.pathname.startsWith("/auth/v1/otp")) return json({});
    if (url.pathname.startsWith("/auth/v1/verify")) { // typing the right code (123456) turns the temporary account into an email one
      const body = req.postDataJSON() as Row;
      if (body.token !== "123456") return json({ code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }, 403);
      Object.assign(userRow, { is_anonymous: false, email: body.email });
    }
    if (url.pathname.startsWith("/auth/v1/signup") || url.pathname.startsWith("/auth/v1/verify") || url.pathname.startsWith("/auth/v1/token"))
      return json({ access_token: "x.y.z", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r", user: userRow });
    if (url.pathname.startsWith("/auth/v1/user")) return json(userRow);

    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.split("/").pop()!;
      const a = (req.postDataJSON() ?? {}) as Row;
      fake.rpcCalls.push(fn);
      (fake.args ??= {})[fn] = a;
      if (fake.refuse === fn) return json({ message: "this trip is locked", code: "P0001" }, 400);
      if (fake.lose === fn) { lost = true; fake.lose = undefined; }
      if (userRow.is_anonymous && !["trip_preview", "forget_me"].includes(fn))
        return json({ message: "Sign in with your email to do this", code: "P0001" }, 400);
      switch (fn) {
        case "create_trip": {
          const tid = id(), code = `code${tid.slice(-4)}`;
          T.trips.push({ id: tid, name: a.trip_name, currency: a.trip_currency, invite_code: code, archived_at: null, budget_cents: null, local_currency: null, local_rate: null, owner_user: user.id, locked_at: null, start_on: null, end_on: null, emoji: null, hue: null, custom_categories: [] });
          T.members.push({ id: id(), trip_id: tid, user_id: user.id, name: a.my_name, is_placeholder: false, removed_at: null, paynow: null, created_at: new Date().toISOString() });
          return json(code);
        }
        case "set_local_currency": T.trips.find((t) => t.id === a.p_trip)!.local_currency = a.p_currency || null; return json(null);
        case "set_local_rate": T.trips.find((t) => t.id === a.p_trip)!.local_rate = a.p_rate; return json(null);
        case "schema_version": return json(31);
        case "is_admin": return json(user.id === fake.admin);
        case "admin_trips": return json(T.trips.map((t) => ({ id: t.id, name: t.name, currency: t.currency, created_at: "2026-12-01T00:00:00Z", archived_at: null, people: T.members.filter((m) => m.trip_id === t.id).map((m) => m.name), expenses: T.expenses.filter((e) => e.trip_id === t.id).length, total: T.expenses.filter((e) => e.trip_id === t.id).reduce((s, e) => s + e.amount_trip_cents, 0) })));
        case "admin_trip": return json({ trip: T.trips.find((t) => t.id === a.p_trip), members: T.members.filter((m) => m.trip_id === a.p_trip), expenses: T.expenses.filter((e) => e.trip_id === a.p_trip), settlements: [] });
        case "trip_preview": {
          const t = T.trips.find((x) => x.invite_code === a.code);
          return json(t ? { name: t.name, unclaimed: T.members.filter((m) => m.trip_id === t.id && m.is_placeholder).map((m) => ({ id: m.id, name: m.name })) } : null);
        }
        case "join_trip_as": {
          const t = T.trips.find((x) => x.invite_code === a.code)!;
          if (T.members.some((m) => m.trip_id === t.id && m.user_id === user.id && !m.removed_at)) return json(t.id); // already in, as on the real server
          const claimed = a.claim && T.members.find((m) => m.id === a.claim);
          if (claimed) Object.assign(claimed, { user_id: user.id, is_placeholder: false });
          else T.members.push({ id: id(), trip_id: t.id, user_id: user.id, name: a.my_name, is_placeholder: false, removed_at: null, paynow: null, created_at: new Date().toISOString() });
          return json(t.id);
        }
        case "add_placeholder": {
          const mid = id();
          T.members.push({ id: mid, trip_id: a.p_trip, user_id: id(), name: a.p_name, is_placeholder: true, removed_at: null, paynow: null, created_at: new Date().toISOString() });
          return json(mid);
        }
        case "save_expense_v3": case "save_expense_v4": {
          const old = T.expenses.find((e) => e.client_ref === a.p_ref);
          if (old) return json(old.id);
          const eid = id();
          let root: string | null = null, repeat: string | null = null;
          if (a.p_id) { // an edit retires the old version and starts a new one in the same family, like the real function
            const prev = T.expenses.find((e) => e.id === a.p_id);
            if (prev) { prev.deleted_at = new Date().toISOString(); root = prev.root_id ?? prev.id; repeat = prev.recurring_id; }
          }
          T.expenses.push({ id: eid, client_ref: a.p_ref, trip_id: a.p_trip, description: a.p_description, paid_by: a.p_paid_by, amount_cents: a.p_amount_cents, currency: a.p_currency,
            rate: a.p_rate, amount_trip_cents: a.p_amount_trip_cents, split_mode: a.p_mode, spent_on: a.p_date, created_at: new Date().toISOString(), category: a.p_category,
            note: a.p_note, items: a.p_items, root_id: root, recurring_id: repeat, created_by: user.id, deleted_at: null, receipt_path: null, receipt_paths: [], tags: a.p_tags ?? [],
            expense_shares: Object.entries(a.p_shares as Record<string, number>).map(([member_id, cents]) => ({ member_id, cents })),
            expense_payers: a.p_payers ? Object.entries(a.p_payers as Record<string, number>).map(([member_id, cents]) => ({ member_id, cents })) : [] });
          return json(eid);
        }
        case "delete_expense": {
          const e = T.expenses.find((x) => x.id === a.p_id);
          if (e) Object.assign(e, { deleted_at: new Date().toISOString(), deleted_by: user.id });
          return json(null);
        }
        case "set_trip_look": Object.assign(T.trips.find((t) => t.id === a.p_trip)!, { start_on: a.p_start, end_on: a.p_end, emoji: a.p_emoji, hue: a.p_hue }); return json(null);
        case "set_custom_categories": T.trips.find((t) => t.id === a.p_trip)!.custom_categories = a.p_list; return json(null);
        case "my_trip_balances": return json([]);
        case "record_settlement": {
          // like the real server, refuse arguments the function doesn't have
          const extra = Object.keys(a).filter((k) => !["p_trip", "p_from", "p_to", "p_cents", "p_ref"].includes(k));
          if (extra.length) return json({ message: `Could not find the function public.record_settlement(${extra})`, code: "PGRST202" }, 404);
          if (a.p_ref && T.settlements.some((s) => s.client_ref === a.p_ref)) return json(null);
          T.settlements.push({ id: id(), trip_id: a.p_trip, from_member: a.p_from, to_member: a.p_to, cents: a.p_cents, client_ref: a.p_ref, created_at: new Date().toISOString(), undone_at: null });
          return json(null);
        }
        default: return json(null);
      }
    }

    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.split("/").pop()!;
      let rows = T[table] ?? [];
      // the filters the app uses: column=eq.x, column=is.null and or=(column.eq.x,column.is.null,column.gt.x)
      const match = (r: Row, k: string, v: string) => (v.startsWith("eq.") ? String(r[k]) === v.slice(3) : v === "is.null" ? r[k] == null : v.startsWith("gt.") ? String(r[k] ?? "") > v.slice(3) : true);
      for (const [k, v] of url.searchParams) {
        if (k === "or") rows = rows.filter((r) => v.slice(1, -1).split(",").some((c) => match(r, c.slice(0, c.indexOf(".")), c.slice(c.indexOf(".") + 1))));
        else rows = rows.filter((r) => match(r, k, v));
      }
      if (req.headers()["accept"]?.includes("vnd.pgrst.object")) return rows[0] ? json(rows[0]) : json({ message: "no rows", code: "PGRST116" }, 406);
      // like the real server: never more than 1,000 rows at once, with the full count in Content-Range
      const offset = Number(url.searchParams.get("offset") ?? 0), page = rows.slice(offset, offset + Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000));
      return route.fulfill({ contentType: "application/json", headers: { ...cors, "access-control-expose-headers": "content-range", "content-range": `${page.length ? `${offset}-${offset + page.length - 1}` : "*"}/${rows.length}` }, body: JSON.stringify(page) });
    }
    return json({});
  });
}
