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
