"use client";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, ensureSignedIn } from "@/lib/supabase";

// Friends start with no password. Adding an email attaches it to the same account, so
// clearing the browser or switching phone no longer loses their trips.
export default function Account() {
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"save" | "signin" | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ensureSignedIn().then(setUser).catch(() => {});
  }, []);

  if (!user) return null;
  if (user.email && !user.is_anonymous) {
    return (
      <p className="text-sm opacity-70">
        Signed in as {user.email} ·{" "}
        <button className="underline" onClick={async () => { await supabase.auth.signOut(); window.location.assign("/"); }}>Sign out</button>
      </p>
    );
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setMsg("");
    const redirect = { emailRedirectTo: location.origin };
    const { error } = mode === "save"
      ? await supabase.auth.updateUser({ email }, redirect)
      : await supabase.auth.signInWithOtp({ email, options: { ...redirect, shouldCreateUser: false } });
    setBusy(false);
    if (error) return setErr(error.message);
    setMsg(mode === "save"
      ? "Check your email and tap the link to finish. You can keep using the app meanwhile."
      : "Check your email and tap the link to sign in on this device.");
  }

  return (
    <div className="rounded border p-3 text-sm space-y-2">
      <p>Using a temporary account on this device. Add your email so you never lose your trips.</p>
      {mode === null ? (
        <div className="flex gap-3">
          <button className="rounded bg-black px-3 py-1.5 text-white" onClick={() => setMode("save")}>Save my account</button>
          <button className="rounded border px-3 py-1.5" onClick={() => setMode("signin")}>I already have one</button>
        </div>
      ) : (
        <form onSubmit={send} className="space-y-2">
          <input className="w-full rounded border p-2" type="email" required placeholder="you@example.com" value={email} onChange={(x) => setEmail(x.target.value)} />
          <button disabled={busy} className="w-full rounded bg-black p-2 text-white disabled:opacity-50">
            {mode === "save" ? "Email me a link" : "Email me a sign-in link"}
          </button>
        </form>
      )}
      {msg && <p className="text-green-700">{msg}</p>}
      {err && <p className="text-red-600">{err}</p>}
    </div>
  );
}
