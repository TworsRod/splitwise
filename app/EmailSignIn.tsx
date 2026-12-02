"use client";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, ensureSignedIn } from "@/lib/supabase";

// null while loading. `ready` means signed in with an email, which is what writing needs.
export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    ensureSignedIn().then(setUser).catch(() => {});
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { if (s?.user) setUser(s.user); });
    return () => data.subscription.unsubscribe();
  }, []);
  return { user, ready: !!user && !user.is_anonymous && !!user.email };
}

// One form for everything: new here, new phone, or upgrading a temporary account.
export default function EmailSignIn({ reason }: { reason?: string }) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setMsg("");
    const redirect = location.href.split("#")[0]; // come back to this same page after tapping the link
    const { data } = await supabase.auth.getSession();
    let error = null as { message: string } | null;
    if (data.session?.user.is_anonymous) {
      // keep this phone's temporary account (and any trips on it) by attaching the email to it
      ({ error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: redirect }));
      // that email already has an account (e.g. from another phone): just sign in to it instead
      if (error && /already|registered|exists/i.test(error.message))
        ({ error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: true } }));
    } else {
      ({ error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: true } }));
    }
    setBusy(false);
    if (error) return setErr(/rate limit|too many|over_email/i.test(error.message) ? "Too many sign-in emails were sent in the last hour. Wait a bit and try again, or use Continue with Google." : error.message);
    setMsg("Check your email and tap the link. It brings you back here, signed in.");
  }

  async function google() {
    setErr("");
    const redirectTo = location.href.split("#")[0];
    const { data } = await supabase.auth.getSession();
    // a temporary account links Google to itself, so its trips come along; otherwise it's a normal Google sign-in
    if (data.session?.user.is_anonymous) {
      const linked = await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo } });
      if (!linked.error) return;
    }
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) setErr(error.message);
  }

  return (
    <form onSubmit={send} className="space-y-2 rounded border p-3 text-sm">
      <p className="font-medium">{reason ?? "Sign in with your email"}</p>
      <button type="button" onClick={google} className="w-full rounded border p-2 font-medium">Continue with Google</button>
      <p className="text-center opacity-60">or</p>
      <p className="opacity-70">No password. We email you a link, and the same email works on every phone you use.</p>
      <input className="w-full rounded border p-2" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(x) => setEmail(x.target.value)} />
      <button disabled={busy} className="w-full rounded bg-primary p-2 text-on-primary disabled:opacity-50">Email me a sign-in link</button>
      {msg && <p role="status" className="text-positive">{msg}</p>}
      {err && <p role="alert" className="text-negative">{err}</p>}
    </form>
  );
}
