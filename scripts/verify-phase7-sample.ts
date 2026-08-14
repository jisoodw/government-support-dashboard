import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";

const { Client } = pg;
const client = new Client({
  connectionString: requireServerEnv("SUPABASE_DATABASE_URL"),
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-phase7-sample-verification",
});

await client.connect();
try {
  const counts = (await client.query<{
    total: string;
    bizinfo: string;
    kstartup: string;
    distinct_pairs: string;
    raw_count: string;
  }>(`
    select
      count(*)::text as total,
      count(*) filter (where gp.source = 'bizinfo')::text as bizinfo,
      count(*) filter (where gp.source = 'kstartup')::text as kstartup,
      count(distinct (gp.source, gp.source_id))::text as distinct_pairs,
      count(raw.program_id)::text as raw_count
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
  `)).rows[0];
  assert.ok(counts);
  assert.ok(Number(counts.bizinfo) >= 100);
  assert.ok(Number(counts.kstartup) >= 100);
  assert.equal(counts.total, counts.distinct_pairs, "source + source_id 중복이 있습니다.");
  assert.equal(counts.total, counts.raw_count, "raw payload가 누락된 공고가 있습니다.");

  const latestRuns = await client.query<{
    source: string;
    id: string;
    total_count: number;
    target_count: number;
    processed_count: number;
    inserted_count: number;
    updated_count: number;
    unchanged_count: number;
    failed_count: number;
    current_page: number;
    status: string;
    started_at: Date;
    page_count: string;
    successful_pages: string;
  }>(`
    with latest as (
      select distinct on (source) *
      from public.initial_sync_runs
      where mode = 'sample' and target_count = 100
      order by source, started_at desc
    )
    select
      r.source, r.id, r.total_count, r.target_count, r.processed_count,
      r.inserted_count, r.updated_count, r.unchanged_count, r.failed_count,
      r.current_page, r.status, r.started_at,
      count(p.id)::text as page_count,
      count(p.id) filter (where p.status = 'success')::text as successful_pages
    from latest r
    left join public.initial_sync_pages p on p.run_id = r.id
    group by r.id, r.source, r.total_count, r.target_count, r.processed_count,
      r.inserted_count, r.updated_count, r.unchanged_count, r.failed_count,
      r.current_page, r.status, r.started_at
    order by r.source
  `);
  assert.equal(latestRuns.rowCount, 2);
  for (const run of latestRuns.rows) {
    assert.equal(run.target_count, 100);
    assert.equal(run.processed_count, 100);
    assert.equal(run.inserted_count, 0);
    assert.equal(run.updated_count, 0);
    assert.equal(run.unchanged_count, 100);
    assert.equal(run.failed_count, 0);
    assert.equal(run.status, "completed");
    const expectedPages = run.source === "bizinfo" ? 10 : 5;
    assert.equal(run.current_page, expectedPages);
    assert.equal(Number(run.page_count), expectedPages);
    assert.equal(Number(run.successful_pages), expectedPages);
  }

  const collectedAt = await client.query<{ invalid: string }>(`
    with latest as (
      select distinct on (source) source, started_at
      from public.initial_sync_runs
      where mode = 'sample' and target_count = 100
      order by source, started_at desc
    )
    select count(*)::text as invalid
    from public.government_programs gp
    join latest r on r.source = gp.source
    where gp.collected_at >= r.started_at
       or gp.last_collected_at < gp.collected_at
  `);
  assert.equal(collectedAt.rows[0]?.invalid, "0", "collected_at 최초 값이 보존되지 않았습니다.");

  const kstartupPolicy = await client.query<{
    published_nonnull: string;
    ministry_nonnull: string;
  }>(`
    select
      count(*) filter (where published_date is not null)::text as published_nonnull,
      count(*) filter (where ministry is not null)::text as ministry_nonnull
    from public.government_programs
    where source = 'kstartup'
  `);
  assert.deepEqual(kstartupPolicy.rows[0], {
    published_nonnull: "0",
    ministry_nonnull: "0",
  });

  const metrics = (await client.query<{
    total_programs: string;
    today_new_programs: string;
    today_closing_programs: string;
    closing_within_7_days_programs: string;
  }>("select * from public.get_dashboard_metrics()" )).rows[0];
  assert.ok(metrics);
  assert.equal(metrics.total_programs, counts.total);

  const recent = await client.query<{ source: string; count: string; expired: string }>(`
    with ranked as (
      select
        gp.source,
        row_number() over (
          partition by gp.source
          order by gp.published_date desc nulls last,
            gp.start_date desc nulls last, gp.collected_at desc, gp.source_id desc
        ) as source_rank,
        coalesce(
          gp.published_date::timestamp at time zone 'Asia/Seoul',
          gp.start_date,
          gp.collected_at
        ) as display_sort_at,
        gp.end_date,
        gp.is_ongoing,
        gp.source_id
      from public.government_programs gp
      where gp.is_ongoing
         or (gp.end_date at time zone 'Asia/Seoul')::date >=
            (now() at time zone 'Asia/Seoul')::date
    ), selected as (
      select * from ranked
      where source_rank <= 4
      order by display_sort_at desc, source, source_id desc
      limit 8
    )
    select source, count(*)::text as count,
      count(*) filter (
        where not is_ongoing and
          (end_date at time zone 'Asia/Seoul')::date <
          (now() at time zone 'Asia/Seoul')::date
      )::text as expired
    from selected
    group by source
    order by source
  `);
  assert.equal(recent.rows.reduce((sum, row) => sum + Number(row.count), 0), 8);
  assert.ok(recent.rows.every((row) => row.expired === "0"));

  console.log(JSON.stringify({
    status: "passed",
    database: {
      total_programs: Number(counts.total),
      bizinfo_programs: Number(counts.bizinfo),
      kstartup_programs: Number(counts.kstartup),
      distinct_source_pairs: Number(counts.distinct_pairs),
      raw_payloads: Number(counts.raw_count),
    },
    latest_sample_runs: latestRuns.rows.map((run) => ({
      source: run.source,
      total_count: run.total_count,
      target_count: run.target_count,
      processed_count: run.processed_count,
      inserted_count: run.inserted_count,
      updated_count: run.updated_count,
      unchanged_count: run.unchanged_count,
      failed_count: run.failed_count,
      pages: Number(run.page_count),
      status: run.status,
    })),
    collected_at_preserved: true,
    kstartup_published_date_null: true,
    dashboard_metrics: metrics,
    dashboard_recent_sources: Object.fromEntries(
      recent.rows.map((row) => [row.source, Number(row.count)]),
    ),
  }, null, 2));
} finally {
  await client.end();
}
