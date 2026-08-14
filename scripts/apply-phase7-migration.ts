import { readFile } from "node:fs/promises";
import pg from "pg";
import { requireServerEnv } from "./env.ts";

const { Client } = pg;
const version = "20260812020000";
const name = "create_initial_sync_progress";
const migrationUrl = new URL(
  `../supabase/migrations/${version}_${name}.sql`,
  import.meta.url,
);
const sql = await readFile(migrationUrl, "utf8");
const client = new Client({
  connectionString: requireServerEnv("SUPABASE_DATABASE_URL"),
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-phase7-migration",
});

await client.connect();
try {
  const tableCheck = await client.query<{ exists: boolean }>(`
    select to_regclass('public.initial_sync_runs') is not null
      and to_regclass('public.initial_sync_pages') is not null as exists
  `);
  if (!tableCheck.rows[0].exists) await client.query(sql);

  const historyColumns = await client.query<{ column_name: string }>(`
    select column_name
    from information_schema.columns
    where table_schema = 'supabase_migrations'
      and table_name = 'schema_migrations'
  `);
  const columns = new Set(historyColumns.rows.map((row) => row.column_name));
  const history = await client.query<{ exists: boolean }>(`
    select exists (
      select 1 from supabase_migrations.schema_migrations where version = $1
    ) as exists
  `, [version]);
  if (!history.rows[0].exists) {
    if (columns.has("name") && columns.has("statements")) {
      await client.query(`
        insert into supabase_migrations.schema_migrations (version, name, statements)
        values ($1, $2, $3::text[])
      `, [version, name, [sql]]);
    } else if (columns.has("name")) {
      await client.query(`
        insert into supabase_migrations.schema_migrations (version, name)
        values ($1, $2)
      `, [version, name]);
    } else {
      await client.query(`
        insert into supabase_migrations.schema_migrations (version) values ($1)
      `, [version]);
    }
  }

  const validation = await client.query<{
    runs_rls: boolean;
    pages_rls: boolean;
    version_recorded: boolean;
  }>(`
    select
      (select relrowsecurity from pg_class where oid = 'public.initial_sync_runs'::regclass)
        as runs_rls,
      (select relrowsecurity from pg_class where oid = 'public.initial_sync_pages'::regclass)
        as pages_rls,
      exists (
        select 1 from supabase_migrations.schema_migrations where version = $1
      ) as version_recorded
  `, [version]);
  console.log(JSON.stringify({
    status: "passed",
    migration: version,
    tables: ["initial_sync_runs", "initial_sync_pages"],
    ...validation.rows[0],
  }, null, 2));
} finally {
  await client.end();
}
