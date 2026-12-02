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
  const forget = (
    <p className="text-sm opacity-70">
      <button className="underline" onClick={async () => {
        if (!confirm("Remove your name from every trip and sign out? The group's numbers stay, but your name becomes \"Former member\" and you lose access. You need a zero balance everywhere first.")) return;
        const { error } = await supabase.rpc("forget_me");
        if (error) { setErr(error.message); return; }
        await supabase.auth.signOut();
        window.location.assign("/");
      }}>Delete my data</button>
    </p>
  );
  if (user.email && !user.is_anonymous) {
    return (
      <div className="space-y-1">
        <p className="text-sm opacity-70">
          Signed in as {user.email} ·{" "}
          <button className="underline" onClick={async () => { await supabase.auth.signOut(); window.location.assign("/"); }}>Sign out</button>
        </p>
        {forget}
        {err && <p role="alert" className="text-sm text-negative">{err}</p>}
      </div>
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
          <button className="rounded bg-primary px-3 py-1.5 text-on-primary" onClick={() => setMode("save")}>Save my account</button>
          <button className="rounded border px-3 py-1.5" onClick={() => setMode("signin")}>I already have one</button>
        </div>
      ) : (
        <form onSubmit={send} className="space-y-2">
          <input className="w-full rounded border p-2" type="email" required placeholder="you@example.com" value={email} onChange={(x) => setEmail(x.target.value)} />
          <button disabled={busy} className="w-full rounded bg-primary p-2 text-on-primary disabled:opacity-50">
            {mode === "save" ? "Email me a link" : "Email me a sign-in link"}
          </button>
        </form>
      )}
      {msg && <p role="status" className="text-positive">{msg}</p>}
      {err && <p role="alert" className="text-negative">{err}</p>}
      {forget}
    </div>
  );
}
