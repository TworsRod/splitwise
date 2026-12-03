"use client";
import { captchaOptions } from "@/lib/captcha";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { forgetLaunch } from "@/lib/lastTrip";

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
  // which kind of email went out decides how its code is checked
  const [sent, setSent] = useState<"email" | "email_change" | null>(null);
  const [code, setCode] = useState("");

  // A home-screen app on iPhone can't share a login with Safari, so a typed code is what signs the app in.
  async function verify(e: React.SyntheticEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    // if the email was sent earlier (or in another visit) we don't know which kind it was, so try both
    let error: { message: string } | null = null;
    for (const type of sent ? [sent] : (["email", "email_change"] as const)) {
      ({ error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type }));
      if (!error) break;
    }
    setBusy(false);
    if (error) return setErr("That code didn't work. Check the latest email, or send a new one.");
    forgetLaunch(); // after signing in, open the last trip again
    location.reload();
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setMsg("");
    const redirect = location.href.split("#")[0]; // come back to this same page after tapping the link
    const { data } = await supabase.auth.getSession();
    let error = null as { message: string } | null;
    let kind: "email" | "email_change" = "email";
    if (data.session?.user.is_anonymous) {
      kind = "email_change";
      // keep this phone's temporary account (and any trips on it) by attaching the email to it
      ({ error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: redirect }));
      // that email already has an account (e.g. from another phone): just sign in to it instead
      if (error && /already|registered|exists/i.test(error.message))
        { kind = "email"; ({ error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: true, ...(await captchaOptions()) } })); }
    } else {
      ({ error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: true, ...(await captchaOptions()) } }));
    }
    setBusy(false);
    if (error) return setErr(/rate limit|too many|over_email|only request this after/i.test(error.message) ? "Too many sign-in emails were sent just now. Wait a minute and try again, or type the code from the latest email you already got, or use Continue with Google." : error.message);
    setSent(kind);
    setMsg("Check your email. Type the code from it below (best for the Home Screen app), or tap the link in it.");
  }

  async function google() {
    setErr("");
    const redirectTo = location.href.split("#")[0];
    const { data } = await supabase.auth.getSession();
    // a temporary account links Google to itself, so its trips come along; otherwise it's a normal Google sign-in
    // after a failed link (that Google email already has an account) go for a plain Google sign-in instead
    const alreadyHas = location.search.includes("error_code=email_exists");
    if (data.session?.user.is_anonymous && !alreadyHas) {
      const linked = await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo } });
      if (!linked.error) return;
    }
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) setErr(error.message);
  }

  return (
    <form onSubmit={send} className="space-y-2 rounded-xl border p-3 text-sm">
      <p className="font-medium">{reason ?? "Sign in with your email"}</p>
      <button type="button" onClick={google} className="w-full rounded-xl border p-2 font-medium">Continue with Google</button>
      <p className="text-center text-subtle">or</p>
      <p className="text-subtle">No password. We email you a link, and the same email works on every phone you use.</p>
      <input className="w-full rounded-xl border p-2" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(x) => setEmail(x.target.value)} />
      <button disabled={busy} className="w-full rounded-xl bg-primary p-2 text-on-primary disabled:opacity-50">Email me a sign-in link</button>
      {typeof location !== "undefined" && location.search.includes("error_code=email_exists") && <p role="status" className="text-subtle">That email already has an account. Tap Continue with Google again to sign in to it.</p>}
      {msg && <p role="status" className="text-positive">{msg}</p>}
      {(sent || email.includes("@")) && (
        <div className="space-y-2">
          <input className="w-full rounded-xl border p-2 tracking-widest" inputMode="numeric" autoComplete="one-time-code" aria-label="Code from your email" placeholder="Code from the email (if you have one)" value={code} onChange={(x) => setCode(x.target.value)} />
          <button type="button" disabled={busy || code.trim().length < 6} onClick={verify} className="w-full rounded-xl bg-primary p-2 text-on-primary disabled:opacity-50">Sign in with code</button>
        </div>
      )}
      {err && <p role="alert" className="text-negative">{err}</p>}
    </form>
  );
}
