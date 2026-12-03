"use client";
import { useConfirm } from "./Confirm";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import EmailSignIn from "./EmailSignIn";
import ThemePicker from "./ThemePicker";
import Backup from "./Backup";
import HelpCard from "./HelpCard";

// Friends start with no password. Adding an email attaches it to the same account, so
// clearing the browser or switching phone no longer loses their trips.
export default function Account() {
  const [user, setUser] = useState<User | null>(null);
  const [err, setErr] = useState("");
  const [ask, askUi] = useConfirm();

  useEffect(() => {
    ensureSignedIn().then(setUser).catch(() => {});
  }, []);

  if (!user) return null;
  const forget = (
    <p className="text-sm text-subtle">
      <button className="underline" onClick={async () => {
        if (!(await ask("Remove your name from every trip and sign out? The group's numbers stay, but your name becomes \"Former member\" and you lose access. You need a zero balance everywhere first.", "Delete my data"))) return;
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
        <ThemePicker />
        <p className="text-sm text-subtle">
          Signed in as {user.email} ·{" "}
          <button className="underline" onClick={async () => { await supabase.auth.signOut(); window.location.assign("/"); }}>Sign out</button>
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
