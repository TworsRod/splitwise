"use client";
import { useConfirm } from "./Confirm";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import EmailSignIn from "./EmailSignIn";
import ThemePicker from "./ThemePicker";
import Backup from "./Backup";
import HelpCard from "./HelpCard";
import { forgetPhoneData } from "@/lib/lastTrip";
import { loadOutbox, plain } from "@/lib/outbox";

// Sign out of this phone only (it works with no signal too), and take its notifications and saved trips with it.
async function signOutHere() {
  try {
    const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription();
    if (sub) { await supabase.rpc("stop_push_sub", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
  } catch { /* no notifications on this phone */ }
  await supabase.auth.signOut({ scope: "local" });
  try { forgetPhoneData(localStorage); } catch { /* storage blocked: nothing was saved */ }
  window.location.assign("/");
}
const waiting = () => Object.keys(localStorage).filter((k) => k.startsWith("outbox:")).reduce((n, k) => n + loadOutbox(localStorage, k.slice("outbox:".length)).length, 0);

// Friends start with no password. Adding an email attaches it to the same account, so
// clearing the browser or switching phone no longer loses their trips.
export default function Account() {
  const [user, setUser] = useState<User | null>(null);
  const [err, setErr] = useState("");
  const [ask, askUi] = useConfirm();
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    ensureSignedIn().then(async (u) => {
      setUser(u);
      if (u.email) setAdmin((await supabase.rpc("is_admin")).data === true); // only decides whether to show the link
    }).catch(() => {});
  }, []);

  if (!user) return null;
  const forget = (
    <p className="text-sm text-subtle">
      <button className="underline" onClick={async () => {
        if (!(await ask("Remove your name from every trip and sign out? The group's numbers stay, but your name becomes \"Former member\" and you lose access. You need a zero balance everywhere first.", "Delete my data"))) return;
        const { error } = await supabase.rpc("forget_me");
        if (error) { setErr(plain(error.message)); return; }
        await signOutHere();
      }}>Delete my data</button>
    </p>
  );
  if (user.email && !user.is_anonymous) {
    return (
      <div className="space-y-1">
        {admin && <Link className="flex min-h-[44px] items-center justify-center rounded-xl border bg-surface font-medium" href="/admin">All trips (admin)</Link>}
        <ThemePicker />
        <p className="text-sm text-subtle">
          Signed in as {user.email} ·{" "}
          <button className="underline" onClick={async () => {
            const n = waiting();
            if (n && !(await ask(`${n} change${n === 1 ? " on this phone hasn't" : "s on this phone haven't"} been sent yet. Signing out deletes ${n === 1 ? "it" : "them"}.`, "Sign out anyway"))) return;
            await signOutHere();
          }}>Sign out</button>
        </p>
        <Backup />
        <HelpCard />
        {forget}
        {askUi}
        {err && <p role="alert" className="text-sm text-negative">{err}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <ThemePicker />
      <EmailSignIn reason="Sign in with your email" />
      <HelpCard />
      {forget}
      {askUi}
      {err && <p role="alert" className="text-sm text-negative">{err}</p>}
    </div>
  );
}
