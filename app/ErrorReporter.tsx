"use client";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { worthReporting } from "@/lib/errorReport";

// Sends unexpected errors to our own error log (nothing outside the app, nothing personal: just the message, the page and the browser).
export default function ErrorReporter() {
  useEffect(() => {
    const seen = new Set<string>();
    const send = async (message: string | undefined, detail: string | undefined) => {
      if (!worthReporting(message, seen)) return;
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        await supabase.rpc("report_error", { p_message: message!.slice(0, 500), p_detail: (detail ?? "").slice(0, 2000), p_page: location.pathname.replace(/[0-9a-f-]{36}/g, ":id"), p_agent: navigator.userAgent.slice(0, 200) });
      } catch { /* the log is a nice-to-have */ }
    };
    const onError = (e: ErrorEvent) => send(e.message, e.error?.stack);
    const onRejection = (e: PromiseRejectionEvent) => send(e.reason?.message ?? String(e.reason), e.reason?.stack);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
  return null;
}
