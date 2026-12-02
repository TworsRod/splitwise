"use client";
import { useEffect, useState } from "react";
import { supabase, ensureSignedIn } from "@/lib/supabase";

const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Free web push. On iPhones it only works once the app has been added to the Home Screen.
export default function Notifications() {
  const [state, setState] = useState<"checking" | "unsupported" | "off" | "on">("checking");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!ok) { setState("unsupported"); return; } // eslint-disable-line react-hooks/set-state-in-effect -- browser feature check
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setState(s ? "on" : "off")).catch(() => setState("off"));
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
      if (error) throw error;
      setState("on");
    } catch (e) { setMsg(`Couldn't turn on notifications: ${(e as Error).message}`); }
  }
  async function turnOff() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await supabase.rpc("stop_push_sub", { p_endpoint: sub.endpoint }); await sub.unsubscribe(); }
    setState("off");
  }

  return (
    <div className="space-y-1 text-sm">
      <button className="w-full rounded-xl border p-2" onClick={state === "on" ? turnOff : turnOn}>
        {state === "on" ? "Notifications on (tap to turn off)" : "Notify me when friends add expenses"}
      </button>
      {msg && <p role="alert" className="text-negative">{msg}</p>}
    </div>
  );
}
