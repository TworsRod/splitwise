// Sends web-push notifications. GET returns the public key phones need to subscribe.
// POST {kind, id} comes from a database trigger; each expense or payment is only ever announced once.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };

// The signing keys are made on first use and live only in a table nobody but this function can read.
async function keys() {
  const got = await db.from("push_keys").select("public_key,private_key").eq("id", 1).maybeSingle();
  if (got.data) return got.data;
  const k = webpush.generateVAPIDKeys();
  await db.from("push_keys").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { ignoreDuplicates: true });
  return (await db.from("push_keys").select("public_key,private_key").eq("id", 1).single()).data!;
}

const money = (c: number, cur: string) => {
  // same table as lib/format.ts and currency_digits() in the database
  const d = "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF".split(" ").includes(cur) ? 0
    : "BHD IQD JOD KWD LYD OMR TND".split(" ").includes(cur) ? 3 : 2;
  return `${cur} ${(c / 10 ** d).toFixed(d)}`;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const k = await keys();
  if (req.method === "GET") return Response.json({ publicKey: k.public_key }, { headers: cors });

  const { kind, id } = await req.json().catch(() => ({}));
  if (!["expenses", "settlements"].includes(kind) || typeof id !== "string") return new Response("bad request", { status: 400, headers: cors });
  const first = await db.from("push_log").insert({ kind, ref: id });
  if (first.error) return Response.json({ skipped: "already sent" }, { headers: cors });

  let tripId: string, text: string, skipUser: string | null = null;
  if (kind === "expenses") {
    const x = (await db.from("expenses").select("trip_id,description,amount_cents,currency,created_by,paid_by").eq("id", id).single()).data;
    if (!x) return new Response("gone", { status: 404, headers: cors });
    tripId = x.trip_id; skipUser = x.created_by;
    const who = (await db.from("members").select("name").eq("trip_id", tripId).eq("user_id", x.created_by).maybeSingle()).data?.name ?? "Someone";
    text = `${who} added ${x.description} (${money(x.amount_cents, x.currency)})`;
  } else {
    const s = (await db.from("settlements").select("trip_id,from_member,to_member,cents").eq("id", id).single()).data;
    if (!s) return new Response("gone", { status: 404, headers: cors });
    tripId = s.trip_id;
    const ms = (await db.from("members").select("id,name,user_id").in("id", [s.from_member, s.to_member])).data ?? [];
    const f = ms.find((m) => m.id === s.from_member), t = ms.find((m) => m.id === s.to_member);
    skipUser = f?.user_id ?? null;
    const cur = (await db.from("trips").select("currency").eq("id", tripId).single()).data?.currency ?? "";
    text = `${f?.name ?? "Someone"} paid ${t?.name ?? "someone"} ${money(s.cents, cur)}`;
  }
  const trip = (await db.from("trips").select("name").eq("id", tripId).single()).data;
  const users = ((await db.from("members").select("user_id").eq("trip_id", tripId).is("removed_at", null).eq("is_placeholder", false)).data ?? [])
    .map((m) => m.user_id).filter((u) => u && u !== skipUser);
  if (users.length === 0) return Response.json({ sent: 0 }, { headers: cors });
  // each phone can switch off expense or payment pings (migration 0027); before that migration everyone gets everything
  const want = kind === "expenses" ? "want_expenses" : "want_payments";
  let got = await db.from("push_subs").select("endpoint,p256dh,auth").in("user_id", users).eq("off", false).eq(want, true);
  if (got.error) got = await db.from("push_subs").select("endpoint,p256dh,auth").in("user_id", users).eq("off", false);
  const subs = got.data ?? [];

  webpush.setVapidDetails("mailto:noreply@example.com", k.public_key, k.private_key);
  const payload = JSON.stringify({ title: trip?.name ?? "Trip expenses", body: text, url: `/trip/${tripId}` });
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
    catch (e) { if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await db.from("push_subs").update({ off: true }).eq("endpoint", s.endpoint); }
  }));
  return Response.json({ sent }, { headers: cors });
});
