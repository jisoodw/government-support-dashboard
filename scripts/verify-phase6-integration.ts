import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";

const { Client } = pg;
const client = new Client({
  connectionString: requireServerEnv("SUPABASE_DATABASE_URL"),
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-phase6-regression",
});

await client.connect();
try {
  const countsResult = await client.query<{
    total_count: string;
    bizinfo_count: string;
    kstartup_count: string;
    composite_distinct_count: string;
    raw_count: string;
  }>(`
    select
      count(*)::text as total_count,
      count(*) filter (where gp.source = 'bizinfo')::text as bizinfo_count,
      count(*) filter (where gp.source = 'kstartup')::text as kstartup_count,
      count(distinct (gp.source, gp.source_id))::text as composite_distinct_count,
      count(raw.program_id)::text as raw_count
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
  `);
  const counts = countsResult.rows[0];
  assert.equal(Number(counts.total_count), 40);
  assert.equal(Number(counts.bizinfo_count), 20);
  assert.equal(Number(counts.kstartup_count), 20);
  assert.equal(Number(counts.composite_distinct_count), 40);
  assert.equal(Number(counts.raw_count), 40);

  const kstartupPolicy = await client.query<{
    published_nonnull: string;
    ministry_nonnull: string;
    invalid_url: string;
    invalid_collection_order: string;
  }>(`
    select
      count(*) filter (where published_date is not null)::text as published_nonnull,
      count(*) filter (where ministry is not null)::text as ministry_nonnull,
      count(*) filter (where original_url !~ '^https?://')::text as invalid_url,
      count(*) filter (where last_collected_at < collected_at)::text as invalid_collection_order
    from public.government_programs
    where source = 'kstartup'
  `);
  assert.deepEqual(kstartupPolicy.rows[0], {
    published_nonnull: "0",
    ministry_nonnull: "0",
    invalid_url: "0",
    invalid_collection_order: "0",
  });

  const metricsResult = await client.query<{
    total_programs: string;
    today_new_programs: string;
    today_closing_programs: string;
    closing_within_7_days_programs: string;
  }>("select * from public.get_dashboard_metrics()");
  const metrics = metricsResult.rows[0];
  assert.equal(Number(metrics.total_programs), 40);

  const kstartupTodayNew = await client.query<{ count: string }>(`
    select count(*)::text as count
    from public.government_programs
    where source = 'kstartup'
      and published_date = (now() at time zone 'Asia/Seoul')::date
  `);
  assert.equal(Number(kstartupTodayNew.rows[0].count), 0);

  const sourceStatus = await client.query<{
    code: string;
    program_count: string;
    status: string | null;
  }>(`
    select
      ds.code,
      count(gp.id)::text as program_count,
      latest.status
    from public.data_sources ds
    left join public.government_programs gp on gp.source = ds.code
    left join lateral (
      select status
      from public.sync_logs
      where source = ds.code
      order by started_at desc, created_at desc
      limit 1
    ) latest on true
    where ds.code in ('bizinfo', 'kstartup')
    group by ds.code, latest.status
    order by ds.code
  `);
  assert.deepEqual(
    sourceStatus.rows.map((row) => [row.code, Number(row.program_count), row.status]),
    [["bizinfo", 20, "success"], ["kstartup", 20, "success"]],
  );

  const recentSources = await client.query<{ source: string; count: string }>(`
    with ranked as (
      select
        source,
        row_number() over (
          partition by source
          order by published_date desc nulls last, collected_at desc, source_id desc
        ) as source_rank,
        coalesce(
          published_date::timestamp at time zone 'Asia/Seoul',
          collected_at
        ) as display_sort_at,
        source_id
      from public.government_programs
    ), recent as (
      select source
      from ranked
      where source_rank <= 4
      order by display_sort_at desc, source, source_id desc
      limit 8
    )
    select source, count(*)::text as count
    from recent
    group by source
    order by source
  `);
  assert.deepEqual(
    recentSources.rows.map((row) => [row.source, Number(row.count)]),
    [["bizinfo", 4], ["kstartup", 4]],
  );

  const latestKstartupLog = await client.query<{
    fetched_count: number;
    new_count: number;
    updated_count: number;
    unchanged_count: number;
    status: string;
  }>(`
    select fetched_count, new_count, updated_count, unchanged_count, status
    from public.sync_logs
    where source = 'kstartup'
    order by started_at desc, created_at desc
    limit 1
  `);
  assert.deepEqual(latestKstartupLog.rows[0], {
    fetched_count: 20,
    new_count: 0,
    updated_count: 0,
    unchanged_count: 20,
    status: "success",
  });

  console.log(JSON.stringify({
    status: "passed",
    database: {
      total_programs: Number(counts.total_count),
      bizinfo_programs: Number(counts.bizinfo_count),
      kstartup_programs: Number(counts.kstartup_count),
      distinct_source_pairs: Number(counts.composite_distinct_count),
      raw_payloads: Number(counts.raw_count),
    },
    dashboard_metrics: metrics,
    today_new_from_kstartup: 0,
    dashboard_recent_sources: Object.fromEntries(
      recentSources.rows.map((row) => [row.source, Number(row.count)]),
    ),
    source_statuses: sourceStatus.rows,
    latest_kstartup_sync: latestKstartupLog.rows[0],
  }, null, 2));
} finally {
  await client.end();
}
