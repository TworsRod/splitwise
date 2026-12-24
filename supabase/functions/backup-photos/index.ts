// Hands the nightly Drive backup (scripts/drive-backup.gs) short-lived links to receipt photos it doesn't have yet.
// POST {secret, have: ["<trip>/<file>", ...]} -> {links: [{path, url}], left}. The database checks the secret (backup_photos).
import { createClient } from "npm:@supabase/supabase-js@2";

const key = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(Deno.env.get("SUPABASE_URL")!, key);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const { secret, have } = await req.json().catch(() => ({}));
  if (typeof secret !== "string") return new Response("bad request", { status: 400 });
  const all = await db.rpc("backup_photos", { p_secret: secret });
  if (all.error) return new Response("not allowed", { status: 401 });
  const skip = new Set(Array.isArray(have) ? have : []);
  const todo = (all.data as string[]).filter((p) => !skip.has(p));
  if (todo.length === 0) return Response.json({ links: [], left: 0 });
  const batch = todo.slice(0, 50); // the script asks again for the rest
  const signed = await db.storage.from("receipts").createSignedUrls(batch, 600);
  if (signed.error) return new Response(signed.error.message, { status: 500 });
  return Response.json({ links: signed.data.filter((s) => s.signedUrl).map((s) => ({ path: s.path, url: s.signedUrl })), left: todo.length - batch.length });
});
