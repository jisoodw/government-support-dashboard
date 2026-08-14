import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";

const { Client } = pg;
const client = new Client({
  connectionString: requireServerEnv("SUPABASE_DATABASE_URL"),
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-mvp-verification",
});

await client.connect();
try {
  const counts = (await client.query<{
    total: string; bizinfo: string; kstartup: string; distinct_pairs: string;
    raw_count: string; classified_count: string;
  }>(`
    select count(*)::text as total,
      count(*) filter (where gp.source='bizinfo')::text as bizinfo,
      count(*) filter (where gp.source='kstartup')::text as kstartup,
      count(distinct (gp.source,gp.source_id))::text as distinct_pairs,
      count(raw.program_id)::text as raw_count,
      count(pc.program_id)::text as classified_count
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id=gp.id
    left join public.program_classifications pc on pc.program_id=gp.id
  `)).rows[0];
  assert.ok(counts);
  assert.equal(Number(counts.bizinfo), 1553);
  assert.equal(Number(counts.kstartup), 4187);
  assert.equal(counts.total, counts.distinct_pairs);
  assert.equal(counts.total, counts.raw_count);
  assert.equal(counts.total, counts.classified_count);

  const kstartupPolicy = (await client.query<{
    outside_scope: string; published_nonnull: string; ministry_nonnull: string;
  }>(`
    select
      count(*) filter (where
        coalesce(raw.raw_payload->>'rcrt_prgs_yn','') <> 'Y'
        and (gp.end_date at time zone 'Asia/Seoul')::date < date '2025-08-12'
      )::text as outside_scope,
      count(*) filter (where gp.published_date is not null)::text as published_nonnull,
      count(*) filter (where gp.ministry is not null)::text as ministry_nonnull
    from public.government_programs gp
    join public.government_program_raw_payloads raw on raw.program_id=gp.id
    where gp.source='kstartup'
  `)).rows[0];
  if (kstartupPolicy?.outside_scope !== "0") {
    const sample = await client.query(`
      select gp.source_id, gp.start_date, gp.end_date,
        raw.raw_payload->>'pbanc_rcpt_bgng_dt' as raw_start,
        raw.raw_payload->>'pbanc_rcpt_end_dt' as raw_end,
        raw.raw_payload->>'rcrt_prgs_yn' as recruiting
      from public.government_programs gp
      join public.government_program_raw_payloads raw on raw.program_id=gp.id
      where gp.source='kstartup'
        and coalesce(raw.raw_payload->>'rcrt_prgs_yn','') <> 'Y'
        and (gp.end_date at time zone 'Asia/Seoul')::date < date '2025-08-12'
      order by gp.start_date desc limit 5
    `);
    console.log(JSON.stringify({ outside_scope_sample: sample.rows }, null, 2));
  }
  assert.deepEqual(kstartupPolicy, {
    outside_scope: "0", published_nonnull: "0", ministry_nonnull: "0",
  });

  const categories = await client.query<{ category: string; count: string }>(`
    select category, count(*)::text as count
    from public.program_classifications pc, unnest(pc.categories) category
    group by category order by category
  `);
  assert.ok(categories.rowCount && categories.rowCount >= 8);

  const fullRuns = await client.query<{ source: string; total_count: number; failed_count: number; status: string }>(`
    select source,total_count,failed_count,status from public.initial_sync_runs
    where id in (
      'd3fd27fc-4c54-43d5-bed9-c44649054a8c',
      '1f95372c-c015-4b40-89b1-4665c512a539',
      '71b47331-2298-4213-abeb-827b91c3dd4d'
    ) order by started_at
  `);
  assert.equal(fullRuns.rowCount, 3);
  assert.ok(fullRuns.rows.every((run) => run.status === "completed" && run.failed_count === 0));

  const metrics = (await client.query("select * from public.get_dashboard_metrics()" )).rows[0];
  assert.equal(Number(metrics.total_programs), Number(counts.total));

  console.log(JSON.stringify({
    status: "passed",
    database: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])),
    kstartup_policy: kstartupPolicy,
    categories: Object.fromEntries(categories.rows.map((row) => [row.category, Number(row.count)])),
    initial_sync_runs: fullRuns.rows,
    dashboard_metrics: metrics,
  }, null, 2));
} finally {
  await client.end();
}
