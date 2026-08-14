import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";
import { BizinfoAdapter, type BizinfoRawItem } from "../lib/sources/bizinfo.ts";
import {
  createServerPostgresPool,
  PostgresGovernmentProgramRepository,
} from "../lib/persistence/postgres-program-repository.ts";
import { syncSourcePage } from "../lib/sync/sync-source.ts";

const { Client } = pg;
const connectionString = requireServerEnv("SUPABASE_DATABASE_URL");
const pool = createServerPostgresPool(connectionString);
const repository = new PostgresGovernmentProgramRepository<BizinfoRawItem>(pool);
const adapter = new BizinfoAdapter();
const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-sample20-validation",
});

await client.connect();
try {
  const results = [];
  for (const page of [1, 2]) {
    const result = await syncSourcePage(adapter, repository, { page, pageSize: 10 });
    assert.equal(result.fetched_count, 10);
    assert.equal(result.failed_count, 0);
    assert.equal(result.status, "success");
    results.push(result);
  }

  const countResult = await client.query<{
    record_count: string;
    distinct_count: string;
    raw_count: string;
  }>(`
    select
      count(*)::text as record_count,
      count(distinct gp.source_id)::text as distinct_count,
      count(raw.program_id)::text as raw_count
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
    where gp.source = 'bizinfo'
  `);
  const counts = countResult.rows[0];
  assert.equal(Number(counts.record_count), 20, "소규모 확대 후 기업마당 공고는 20건이어야 합니다.");
  assert.equal(Number(counts.distinct_count), 20, "20개 source_id가 모두 고유해야 합니다.");
  assert.equal(Number(counts.raw_count), 20, "20건 모두 원본 payload가 있어야 합니다.");

  console.log(JSON.stringify({
    status: "passed",
    requested_pages: 2,
    page_size: 10,
    total_requested: 20,
    stored_records: Number(counts.record_count),
    distinct_source_ids: Number(counts.distinct_count),
    raw_payloads: Number(counts.raw_count),
    sync_results: results.map((result) => ({
      source: result.source,
      fetched_count: result.fetched_count,
      inserted_count: result.inserted_count,
      updated_count: result.updated_count,
      unchanged_count: result.unchanged_count,
      failed_count: result.failed_count,
      started_at: result.started_at,
      finished_at: result.finished_at,
      status: result.status,
    })),
  }, null, 2));
} finally {
  await client.end();
  await pool.end();
}
