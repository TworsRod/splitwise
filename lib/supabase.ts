import { createClient } from "@supabase/supabase-js";
import { captchaOptions } from "./captcha";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
);

// Friends never see a login form: the first visit quietly creates an anonymous
// account that this browser remembers. The invite link is what grants access.
export async function ensureSignedIn() {
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session.user;
  const { data: res, error } = await supabase.auth.signInAnonymously({ options: await captchaOptions() });
  if (error) throw error;
  return res.user!;
}
