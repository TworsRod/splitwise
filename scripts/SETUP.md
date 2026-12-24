# Daily Drive backup and the bot check: one-time setup

## Drive backup (about 5 minutes, free)
1. In Supabase, open SQL editor and run `supabase/migrations/0021_server_backup.sql` (and every later migration file, in order).
2. Go to script.google.com, New project, paste in `scripts/drive-backup.gs`.
3. Pick `setup` in the function list and Run. Approve the Google permission screen (Drive, "connect to an external service", and sending email to yourself).
4. Open Execution log, copy the one `insert into public.backup_keys...` line, run it in the Supabase SQL editor.
5. Pick `backupNow` and Run once. A file called `trip-expenses-auto-backup-<date>.json` should appear in the Drive folder. After that it runs by itself every night around 3 am.

Each run also copies new receipt photos into a `receipts` subfolder (needs the `backup-photos` edge function, `verify_jwt` off) and emails you if the backup fails, the app or notifications don't answer, or the app logged new errors.

Already set up? Paste the new script over the old one, Run `setup` once to approve the email permission, then `backupNow`. The secret stays, so nothing needs pasting into Supabase again.

## Bot check (Cloudflare Turnstile, free)
1. dash.cloudflare.com, sign up (free), Turnstile, Add widget. Name: trip expenses. Hostname: splitwise-ten-psi.vercel.app. Mode: Managed. Create.
2. Copy the Site Key and Secret Key.
3. Vercel, project, Settings, Environment Variables: add `NEXT_PUBLIC_TURNSTILE_SITE_KEY` = the Site Key, then redeploy.
4. Only after that deploy is live: Supabase, Authentication, Attack Protection, turn on CAPTCHA, provider Turnstile, paste the Secret Key, Save.
To switch off: untick CAPTCHA in Supabase.
