import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";

const { Client } = pg;
const connectionString = requireServerEnv("SUPABASE_DATABASE_URL");
const supabaseUrl = requireServerEnv("SUPABASE_URL");
const secretKey =
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!secretKey) throw new Error("SUPABASE_SECRET_KEY 환경변수가 설정되지 않았습니다.");

const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-schema-validation",
});

await client.connect();
try {
  const tables = [
    "data_sources",
    "government_programs",
    "government_program_raw_payloads",
    "program_classifications",
    "program_ai_analyses",
    "sync_logs",
    "initial_sync_runs",
    "initial_sync_pages",
  ];

  const tableResult = await client.query<{ table_name: string }>(`
    select table_name
    from information_schema.tables
    where table_schema = 'public'
      and table_name = any($1::text[])
    order by table_name
  `, [tables]);
  assert.equal(tableResult.rows.length, tables.length, "필수 테이블 8개가 모두 있어야 합니다.");

  const uniqueResult = await client.query<{ definition: string }>(`
    select pg_get_constraintdef(c.oid) as definition
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'government_programs'
      and c.contype = 'u'
  `);
  assert.ok(
    uniqueResult.rows.some((row) => /unique \(source, source_id\)/i.test(row.definition)),
    "source + source_id unique 제약이 있어야 합니다.",
  );

  const triggerResult = await client.query<{ trigger_name: string }>(`
    select trigger_name
    from information_schema.triggers
    where event_object_schema = 'public'
      and event_object_table = 'government_programs'
  `);
  const triggerNames = new Set(triggerResult.rows.map((row) => row.trigger_name));
  assert.ok(triggerNames.has("government_programs_preserve_first_collected_at"));
  assert.ok(triggerNames.has("government_programs_set_db_updated_at"));

  const rlsResult = await client.query<{ enabled_count: number }>(`
    select count(*)::int as enabled_count
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = any($1::text[])
      and c.relrowsecurity
  `, [tables]);
  assert.equal(rlsResult.rows[0].enabled_count, tables.length);

  const functionResult = await client.query<{ exists: boolean }>(`
    select to_regprocedure('public.get_dashboard_metrics(date)') is not null as exists
  `);
  assert.equal(functionResult.rows[0].exists, true);
  const metricsResult = await client.query(`select * from public.get_dashboard_metrics($1::date)`, [
    "2026-08-12",
  ]);
  assert.equal(metricsResult.rows.length, 1);

  const sourceResult = await client.query<{ code: string }>(`
    select code from public.data_sources where code in ('bizinfo', 'kstartup') order by code
  `);
  assert.deepEqual(sourceResult.rows.map((row) => row.code), ["bizinfo", "kstartup"]);

  const syncColumns = await client.query<{ column_name: string }>(`
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'sync_logs'
  `);
  const syncColumnSet = new Set(syncColumns.rows.map((row) => row.column_name));
  for (const name of [
    "source",
    "started_at",
    "finished_at",
    "status",
    "fetched_count",
    "new_count",
    "updated_count",
    "unchanged_count",
    "error_message",
  ]) {
    assert.ok(syncColumnSet.has(name), `sync_logs.${name} 컬럼이 있어야 합니다.`);
  }

  const migrationResult = await client.query<{ version: string }>(`
    select version
    from supabase_migrations.schema_migrations
    where version in ('20260812000000', '20260812010000', '20260812020000')
    order by version
  `);
  assert.deepEqual(
    migrationResult.rows.map((row) => row.version),
    ["20260812000000", "20260812010000", "20260812020000"],
    "Supabase migration 이력 3건이 있어야 합니다.",
  );

  const restResponse = await fetch(`${supabaseUrl}/rest/v1/data_sources?select=code&limit=1`, {
    headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
    cache: "no-store",
  });
  assert.equal(restResponse.ok, true, `Supabase Secret Key REST 검증 실패: HTTP ${restResponse.status}`);

  console.log(JSON.stringify({
    status: "passed",
    checks: {
      migrationApplied: true,
      tables: tableResult.rows.length,
      uniqueSourceId: true,
      immutableCollectedAtTrigger: true,
      updatedAtTrigger: true,
      rlsEnabledTables: rlsResult.rows[0].enabled_count,
      dashboardFunction: true,
      sourceRegistry: sourceResult.rows.map((row) => row.code),
      syncLogColumns: 9,
      secretKeyServerAccess: true,
    },
  }, null, 2));
} finally {
  await client.end();
}
