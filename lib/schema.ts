// The database changes (files in supabase/migrations) this version of the app needs.
// Add each new file here, and have that file replace schema_version() with its own number (a test checks both).
export const MIGRATIONS = ["0030_improvements.sql", "0031_admin_view.sql"];

/** The files the database hasn't had yet, given what schema_version() answered (null: it has no such function, so it is older than all of them). */
export const missingMigrations = (version: number | null) => MIGRATIONS.filter((f) => version === null || parseInt(f, 10) > version);
