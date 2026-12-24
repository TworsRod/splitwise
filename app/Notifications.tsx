"use client";
import { useEffect, useState } from "react";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { plain } from "@/lib/outbox";

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Free web push. On iPhones it only works once the app has been added to the Home Screen.
export default function Notifications() {
  const [state, setState] = useState<"checking" | "unsupported" | "off" | "on">("checking");
  const [msg, setMsg] = useState("");
  const [prefs, setPrefs] = useState<{ expenses: boolean; payments: boolean } | null>(null); // null until loaded, or when the database doesn't have the setting yet
  const [endpoint, setEndpoint] = useState("");

  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!ok) { setState("unsupported"); return; } // eslint-disable-line react-hooks/set-state-in-effect -- browser feature check
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then(async (s) => {
      setState(s ? "on" : "off");
      if (!s) return;
      setEndpoint(s.endpoint);
      const { data } = await supabase.rpc("my_push_prefs", { p_endpoint: s.endpoint });
      if (data?.[0]) setPrefs(data[0]);
    }).catch(() => setState("off"));
  }, []);

  if (state === "checking") return null;
  if (state === "unsupported") return <p className="text-sm text-subtle">Notifications aren&apos;t available in this browser. On an iPhone, add the app to your Home Screen first (Share, then Add to Home Screen).</p>;

  async function turnOn() {
    setMsg("");
    try {
      if ((await Notification.requestPermission()) !== "granted") return setMsg("Notifications are blocked. Allow them in your browser or phone settings, then try again.");
      await ensureSignedIn();
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await (await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/notify`)).json();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
      const j = sub.toJSON();
      const { error } = await supabase.rpc("save_push_sub", { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth });
      if (error) { await sub.unsubscribe(); throw error; } // or the button would claim they're on while the database knows nothing
      setEndpoint(j.endpoint!);
      setPrefs({ expenses: true, payments: true });
      setState("on");
    } catch (e) { setMsg(`Couldn't turn on notifications: ${plain((e as Error).message)}`); }
  }
  async function turnOff() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await supabase.rpc("stop_push_sub", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    setState("off"); setPrefs(null);
  }
  async function change(next: { expenses: boolean; payments: boolean }) {
    const before = prefs;
    setPrefs(next);
    const { error } = await supabase.rpc("set_push_prefs", { p_endpoint: endpoint, p_expenses: next.expenses, p_payments: next.payments });
    if (error) { setPrefs(before); setMsg(`Couldn't save that: ${plain(error.message)}`); } else setMsg("");
  }

  return (
    <div className="space-y-1 text-sm">
      <button className="w-full rounded-xl border p-2" onClick={state === "on" ? turnOff : turnOn}>
        {state === "on" ? "Notifications on (tap to turn off)" : "Notify me when friends add expenses"}
      </button>
      {state === "on" && prefs && (
        <fieldset className="space-y-1 rounded-xl border p-2">
          <legend className="px-1 text-subtle">Tell me about</legend>
          <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={prefs.expenses} onChange={(e) => change({ ...prefs, expenses: e.target.checked })} />New expenses</label>
          <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={prefs.payments} onChange={(e) => change({ ...prefs, payments: e.target.checked })} />Payments</label>
        </fieldset>
      )}
      {msg && <p role="alert" className="text-negative">{msg}</p>}
    </div>
  );
}
