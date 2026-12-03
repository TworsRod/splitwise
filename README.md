# Trip expenses

Splitwise-style app for splitting holiday costs with friends. Next.js + Supabase.

## Setup
1. Create a Supabase project, enable **Anonymous sign-ins** (Authentication → Sign In / Providers).
2. Run `supabase/migrations/*.sql` in the SQL editor, in order.
3. Copy `.env.example` to `.env.local` and fill in the project URL and anon key.
4. `npm install && npm run dev`

Friends join with an invite link and just type their name; no password.

## Offline, scanning, notifications, backup
- **Offline:** a service worker (`public/sw.js`) keeps the app shell; each trip is saved on the phone after every load (`snap:<trip id>`). New expenses added with no signal wait in `outbox:<trip id>` and are sent on reconnect; `save_expense_v3` ignores a repeated `client_ref`, so nothing is added twice. Edits, deletes and settling need a connection.
- **Receipt scanning (beta):** `tesseract.js`, loaded only when used, runs on the phone. First scan downloads the reader (~10 MB).
- **Notifications:** `supabase/functions/notify` (free tier) is pinged by a database trigger (`pg_net`). Its signing keys are generated on first use and kept in `push_keys`, which no app user can read. iPhones need the app on the Home Screen.
- **Backup:** Supabase's free tier has no downloadable backups. Each trip has a CSV export in Settings; a full JSON export can be taken from the database and saved to Drive on request.
- **Free-tier note:** GitHub disables scheduled workflows after 60 days with no commits to the repo; any commit re-arms the keep-alive.

## Sign-in
Email code only (no password). The Google sign-in button was removed because it fails in the iPhone Home Screen app; the Supabase Google provider can stay switched off.

## Sign-in emails: free custom sender
Supabase's built-in email sender allows only a handful of emails per hour. To lift that for free: make a Gmail app password (Google account, Security, 2-Step Verification on, App passwords), then in Supabase go to Authentication, Emails (SMTP settings), turn on custom SMTP: host `smtp.gmail.com`, port `465`, username your Gmail address, password the app password, sender your Gmail address. Then raise Authentication, Rate Limits, "emails sent per hour". Never put the app password in code or chat.

## Sign-in codes (needed for the iPhone Home Screen app)
A Home Screen app on iPhone keeps its login apart from Safari, so a link opened from email signs Safari in, not the app. The app therefore also asks for the code from the email. In Supabase, Authentication, Emails (Templates), edit "Confirm signup", "Magic Link" and "Change Email Address" and add this line to each: `<p>Your code: <b>{{ .Token }}</b></p>`.
