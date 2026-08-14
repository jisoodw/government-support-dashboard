import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";
import { BizinfoAdapter, type BizinfoRawItem } from "../lib/sources/bizinfo.ts";
import {
  createServerPostgresPool,
  PostgresGovernmentProgramRepository,
} from "../lib/persistence/postgres-program-repository.ts";
import { createStaticSourcePage, syncSourcePage } from "../lib/sync/sync-source.ts";

const { Client } = pg;
const connectionString = requireServerEnv("SUPABASE_DATABASE_URL");
const pool = createServerPostgresPool(connectionString);
const repository = new PostgresGovernmentProgramRepository<BizinfoRawItem>(pool);
const adapter = new BizinfoAdapter();
const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-phase45-sync-validation",
});

await client.connect();

let staleSourceId: string | null = null;
let originalTitle: string | null = null;
let needsRestore = false;

try {
  const baselinePage = await adapter.fetchPrograms({ page: 1, pageSize: 5 });
  assert.equal(baselinePage.programs.length, 5);
  assert.equal(baselinePage.issues.length, 0);
  const sourceIds = baselinePage.programs.map((program) => program.sourceId);

  const baseline = await syncSourcePage(
    createStaticSourcePage<BizinfoRawItem, { page: number; pageSize: number }>(
      "bizinfo",
      baselinePage,
    ),
    repository,
    { page: 1, pageSize: 5 },
  );
  assert.equal(
    baseline.failed_count,
    0,
    `기준 동기화 실패: ${JSON.stringify(baseline.failures)}`,
  );

  const beforeRepeat = await readPrograms(sourceIds);
  assert.equal(beforeRepeat.length, 5);
  const collectedAtById = new Map(
    beforeRepeat.map((row) => [row.source_id, new Date(row.collected_at).toISOString()]),
  );

  const repeatPage = await adapter.fetchPrograms({ page: 1, pageSize: 5 });
  assert.deepEqual(
    repeatPage.programs.map((program) => program.sourceId),
    sourceIds,
    "반복 동기화 대상 5건이 같아야 합니다.",
  );
  const unchangedSync = await syncSourcePage(
    createStaticSourcePage<BizinfoRawItem, { page: number; pageSize: number }>(
      "bizinfo",
      repeatPage,
    ),
    repository,
    { page: 1, pageSize: 5 },
  );
  assertCounts(unchangedSync, { inserted: 0, updated: 0, unchanged: 5 });

  staleSourceId = sourceIds[0];
  originalTitle = repeatPage.programs[0].title;
  await client.query(
    `update public.government_programs set title = $1 where source = 'bizinfo' and source_id = $2`,
    ["[PHASE45_CHANGE_DETECTION_STALE_VALUE]", staleSourceId],
  );
  needsRestore = true;

  const changedPage = await adapter.fetchPrograms({ page: 1, pageSize: 5 });
  const changedSync = await syncSourcePage(
    createStaticSourcePage<BizinfoRawItem, { page: number; pageSize: number }>(
      "bizinfo",
      changedPage,
    ),
    repository,
    { page: 1, pageSize: 5 },
  );
  assertCounts(changedSync, { inserted: 0, updated: 1, unchanged: 4 });
  needsRestore = false;

  const finalPrograms = await readPrograms(sourceIds);
  for (const row of finalPrograms) {
    assert.equal(
      new Date(row.collected_at).toISOString(),
      collectedAtById.get(row.source_id),
      `collected_at이 유지되어야 합니다: ${row.source_id}`,
    );
    assert.equal(row.has_raw_payload, true, `raw payload가 있어야 합니다: ${row.source_id}`);
  }

  const restored = finalPrograms.find((row) => row.source_id === staleSourceId);
  assert.equal(restored?.title, originalTitle, "실제 변경된 제목이 원본 값으로 복구되어야 합니다.");

  const totalResult = await client.query<{
    total_count: string;
    bizinfo_count: string;
    distinct_bizinfo_count: string;
  }>(`
    select
      count(*)::text as total_count,
      count(*) filter (where source = 'bizinfo')::text as bizinfo_count,
      count(distinct source_id) filter (where source = 'bizinfo')::text
        as distinct_bizinfo_count
    from public.government_programs
  `);
  const totals = totalResult.rows[0];
  assert.equal(Number(totals.total_count), 20);
  assert.equal(Number(totals.bizinfo_count), 20);
  assert.equal(Number(totals.distinct_bizinfo_count), 20);

  console.log(JSON.stringify({
    status: "passed",
    baseline_sync: summarize(baseline),
    unchanged_sync: summarize(unchangedSync),
    changed_field_sync: summarize(changedSync),
    verification: {
      total_programs: 20,
      bizinfo_programs: 20,
      duplicate_programs: 0,
      repeated_same_data: "updated=0, unchanged=5",
      one_changed_record: "updated=1, unchanged=4",
      collected_at_preserved: true,
      raw_payloads_verified: 5,
    },
  }, null, 2));
} finally {
  if (needsRestore && staleSourceId && originalTitle) {
    await client.query(
      `update public.government_programs set title = $1 where source = 'bizinfo' and source_id = $2`,
      [originalTitle, staleSourceId],
    );
  }
  await client.end();
  await pool.end();
}

async function readPrograms(sourceIds: string[]) {
  const result = await client.query<{
    source_id: string;
    title: string;
    collected_at: Date;
    has_raw_payload: boolean;
  }>(`
    select
      gp.source_id,
      gp.title,
      gp.collected_at,
      raw.raw_payload is not null as has_raw_payload
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
    where gp.source = 'bizinfo' and gp.source_id = any($1::text[])
    order by gp.source_id
  `, [sourceIds]);
  return result.rows;
}

function assertCounts(
  result: Awaited<ReturnType<typeof syncSourcePage<BizinfoRawItem, { page: number; pageSize: number }>>>,
  expected: { inserted: number; updated: number; unchanged: number },
) {
  assert.equal(result.fetched_count, 5);
  assert.equal(result.inserted_count, expected.inserted);
  assert.equal(result.updated_count, expected.updated);
  assert.equal(result.unchanged_count, expected.unchanged);
  assert.equal(result.failed_count, 0);
  assert.equal(result.status, "success");
}

function summarize(result: {
  fetched_count: number;
  inserted_count: number;
  updated_count: number;
  unchanged_count: number;
  failed_count: number;
  status: string;
}) {
  return {
    fetched_count: result.fetched_count,
    inserted_count: result.inserted_count,
    updated_count: result.updated_count,
    unchanged_count: result.unchanged_count,
    failed_count: result.failed_count,
    status: result.status,
  };
}
