# Trip expenses

Splitwise-style app for splitting holiday costs with friends. Next.js + Supabase.

## Setup
1. Create a Supabase project, enable **Anonymous sign-ins** (Authentication → Sign In / Providers).
2. Run `supabase/migrations/*.sql` in the SQL editor, in order.
3. Copy `.env.example` to `.env.local` and fill in the project URL and anon key.
4. `npm install && npm run dev`

Friends join with an invite link and just type their name; no password.
