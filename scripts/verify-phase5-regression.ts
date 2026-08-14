import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";

const { Client } = pg;
const client = new Client({
  connectionString: requireServerEnv("SUPABASE_DATABASE_URL"),
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-phase5-regression",
});

await client.connect();
try {
  const countsResult = await client.query<{
    total_count: string;
    bizinfo_count: string;
    bizinfo_distinct_count: string;
    kstartup_count: string;
    raw_count: string;
  }>(`
    select
      count(*)::text as total_count,
      count(*) filter (where gp.source = 'bizinfo')::text as bizinfo_count,
      count(distinct gp.source_id) filter (where gp.source = 'bizinfo')::text
        as bizinfo_distinct_count,
      count(*) filter (where gp.source = 'kstartup')::text as kstartup_count,
      count(raw.program_id) filter (where gp.source = 'bizinfo')::text as raw_count
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
  `);
  const counts = countsResult.rows[0];
  assert.equal(Number(counts.total_count), 20);
  assert.equal(Number(counts.bizinfo_count), 20);
  assert.equal(Number(counts.bizinfo_distinct_count), 20);
  assert.equal(Number(counts.kstartup_count), 0, "Phase 5에서는 K-Startup을 DB에 저장하지 않습니다.");
  assert.equal(Number(counts.raw_count), 20);

  const metricsResult = await client.query<{
    total_programs: string;
    today_new_programs: string;
    today_closing_programs: string;
    closing_within_7_days_programs: string;
  }>("select * from public.get_dashboard_metrics()");
  assert.equal(Number(metricsResult.rows[0].total_programs), 20);

  const collectedResult = await client.query<{ invalid_count: string }>(`
    select count(*) filter (
      where collected_at is null or last_collected_at < collected_at
    )::text as invalid_count
    from public.government_programs
    where source = 'bizinfo'
  `);
  assert.equal(Number(collectedResult.rows[0].invalid_count), 0);

  const syncResult = await client.query<{
    status: string;
    fetched_count: number;
    new_count: number;
    updated_count: number;
    unchanged_count: number;
  }>(`
    select status, fetched_count, new_count, updated_count, unchanged_count
    from public.sync_logs
    where source = 'bizinfo'
    order by started_at desc, created_at desc
    limit 1
  `);
  assert.equal(syncResult.rows.length, 1);
  assert.ok(["success", "partial"].includes(syncResult.rows[0].status));

  console.log(
    JSON.stringify(
      {
        status: "passed",
        database: {
          total_programs: Number(counts.total_count),
          bizinfo_programs: Number(counts.bizinfo_count),
          bizinfo_distinct_source_ids: Number(counts.bizinfo_distinct_count),
          bizinfo_raw_payloads: Number(counts.raw_count),
          kstartup_programs: Number(counts.kstartup_count),
          collected_at_valid: true,
        },
        dashboard_metrics: metricsResult.rows[0],
        latest_bizinfo_sync: syncResult.rows[0],
      },
      null,
      2,
    ),
  );
} finally {
  await client.end();
}
