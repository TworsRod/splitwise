import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { MIGRATIONS, missingMigrations } from "./schema.ts";

const dir = new URL("../supabase/migrations/", import.meta.url);

test("every SQL file since 0030 is on the app's list, and the newest one reports its own number", () => {
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql") && parseInt(f, 10) >= 30).sort();
  assert.deepEqual(files, MIGRATIONS);
  const newest = files.at(-1)!;
  const sql = readFileSync(new URL(newest, dir), "utf8");
  assert.match(sql, new RegExp(`function public\\.schema_version\\(\\)[^$]*\\$\\$ select ${parseInt(newest, 10)} \\$\\$`));
});

test("names what the database is missing", () => {
  assert.deepEqual(missingMigrations(null), MIGRATIONS);
  assert.deepEqual(missingMigrations(29), MIGRATIONS);
  assert.deepEqual(missingMigrations(30), ["0031_admin_view.sql"]);
  assert.deepEqual(missingMigrations(31), []);
});
