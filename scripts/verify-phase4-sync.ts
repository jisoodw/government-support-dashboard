import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";
import { BizinfoAdapter, type BizinfoRawItem } from "../lib/sources/bizinfo.ts";
import {
  createServerPostgresPool,
  PostgresGovernmentProgramRepository,
} from "../lib/persistence/postgres-program-repository.ts";
import { createStaticSourcePage, syncSourcePage } from "../lib/sync/sync-source.ts";
import type { NormalizedGovernmentProgram } from "../lib/types/government-program.ts";

const { Client } = pg;
const connectionString = requireServerEnv("SUPABASE_DATABASE_URL");
const runStartedAt = new Date().toISOString();
const adapter = new BizinfoAdapter();
const pool = createServerPostgresPool(connectionString);
const repository = new PostgresGovernmentProgramRepository<BizinfoRawItem>(pool);
const verificationClient = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-phase4-verification",
});

await verificationClient.connect();

let staleSourceId: string | null = null;
let staleOriginalTitle: string | null = null;
let needsStaleCleanup = false;

try {
  const firstPage = await adapter.fetchPrograms({ page: 1, pageSize: 5 });
  assert.equal(firstPage.programs.length, 5, "실제 기업마당 공고 5건이 필요합니다.");
  assert.equal(firstPage.issues.length, 0, "첫 5건에 normalize 오류가 없어야 합니다.");
  const sourceIds = firstPage.programs.map((program) => program.sourceId);
  assert.equal(new Set(sourceIds).size, 5, "첫 공고 5건의 source_id가 서로 달라야 합니다.");

  const beforeResult = await verificationClient.query<{ count: string }>(`
    select count(*)::text as count
    from public.government_programs
    where source = 'bizinfo' and source_id = any($1::text[])
  `, [sourceIds]);
  assert.equal(Number(beforeResult.rows[0].count), 0, "첫 검증 전 동일 공고가 없어야 합니다.");

  const firstSync = await syncSourcePage(
    createStaticSourcePage<BizinfoRawItem, { page: number; pageSize: number }>(
      "bizinfo",
      firstPage,
    ),
    repository,
    { page: 1, pageSize: 5 },
  );
  assertSyncResult(firstSync, { inserted: 5, updated: 0, unchanged: 0 });

  const afterFirst = await readStoredPrograms(verificationClient, sourceIds);
  assert.equal(afterFirst.length, 5);
  assertStoredPrograms(firstPage.programs, firstPage.rawRecords, afterFirst);
  const firstCollectedAt = new Map(
    afterFirst.map((row) => [row.source_id, new Date(row.collected_at).toISOString()]),
  );

  // 원격 레코드가 이전 원문 값을 가진 상황을 재현한 뒤 두 번째 실제 normalize 결과가
  // 최신 원문으로 복원하는지 검증합니다. 실패 시 finally에서 반드시 원래 제목으로 복구합니다.
  staleSourceId = firstPage.programs[0].sourceId;
  staleOriginalTitle = firstPage.programs[0].title;
  await verificationClient.query(
    `update public.government_programs set title = $1 where source = 'bizinfo' and source_id = $2`,
    ["[PHASE4_UPDATE_VERIFICATION_STALE_VALUE]", staleSourceId],
  );
  needsStaleCleanup = true;

  const secondPage = await adapter.fetchPrograms({ page: 1, pageSize: 5 });
  assert.equal(secondPage.issues.length, 0);
  assert.deepEqual(
    secondPage.programs.map((program) => program.sourceId),
    sourceIds,
    "두 번째 동기화도 동일한 공고 5건이어야 합니다.",
  );

  const secondSync = await syncSourcePage(
    createStaticSourcePage<BizinfoRawItem, { page: number; pageSize: number }>(
      "bizinfo",
      secondPage,
    ),
    repository,
    { page: 1, pageSize: 5 },
  );
  assertSyncResult(secondSync, { inserted: 0, updated: 1, unchanged: 4 });

  const afterSecond = await readStoredPrograms(verificationClient, sourceIds);
  assert.equal(afterSecond.length, 5);
  assertStoredPrograms(secondPage.programs, secondPage.rawRecords, afterSecond);

  const restoredRow = afterSecond.find((row) => row.source_id === staleSourceId);
  assert.equal(restoredRow?.title, staleOriginalTitle, "변경된 필드가 최신 원문으로 update되어야 합니다.");
  needsStaleCleanup = false;

  const countResult = await verificationClient.query<{
    record_count: string;
    distinct_count: string;
  }>(`
    select
      count(*)::text as record_count,
      count(distinct source_id)::text as distinct_count
    from public.government_programs
    where source = 'bizinfo' and source_id = any($1::text[])
  `, [sourceIds]);
  assert.equal(Number(countResult.rows[0].record_count), 5);
  assert.equal(Number(countResult.rows[0].distinct_count), 5);

  for (const row of afterSecond) {
    assert.equal(
      new Date(row.collected_at).toISOString(),
      firstCollectedAt.get(row.source_id),
      `collected_at이 유지되어야 합니다: ${row.source_id}`,
    );
  }

  const logResult = await verificationClient.query<{
    status: string;
    fetched_count: number;
    new_count: number;
    updated_count: number;
    unchanged_count: number;
  }>(`
    select status, fetched_count, new_count, updated_count, unchanged_count
    from public.sync_logs
    where source = 'bizinfo' and started_at >= $1
    order by started_at asc, created_at asc
  `, [runStartedAt]);
  assert.equal(logResult.rows.length, 2, "이번 검증의 sync log가 2건이어야 합니다.");
  assert.deepEqual(logResult.rows, [
    { status: "success", fetched_count: 5, new_count: 5, updated_count: 0, unchanged_count: 0 },
    { status: "success", fetched_count: 5, new_count: 0, updated_count: 1, unchanged_count: 4 },
  ]);

  console.log(JSON.stringify({
    status: "passed",
    source: "bizinfo",
    first_sync: summarizeSync(firstSync),
    second_sync: summarizeSync(secondSync),
    verification: {
      stored_records: 5,
      distinct_source_ids: 5,
      duplicate_records: 0,
      collected_at_preserved: true,
      changed_field_updated: true,
      raw_payloads_verified: 5,
      sync_logs_verified: 2,
      source_ids: sourceIds,
    },
  }, null, 2));
} finally {
  if (needsStaleCleanup && staleSourceId && staleOriginalTitle) {
    await verificationClient.query(
      `update public.government_programs set title = $1 where source = 'bizinfo' and source_id = $2`,
      [staleOriginalTitle, staleSourceId],
    );
  }
  await verificationClient.end();
  await pool.end();
}

type StoredProgram = {
  source: string;
  source_id: string;
  title: string;
  ministry: string | null;
  agency: string | null;
  description: string | null;
  target: string | null;
  category: string | null;
  start_date: string | null;
  end_date: string | null;
  published_date: string | null;
  original_url: string;
  application_url: string | null;
  keywords: string[];
  collected_at: string;
  last_collected_at: string;
  raw_payload: BizinfoRawItem;
};

async function readStoredPrograms(client: pg.Client, sourceIds: string[]): Promise<StoredProgram[]> {
  const result = await client.query<StoredProgram>(`
    select
      gp.source,
      gp.source_id,
      gp.title,
      gp.ministry,
      gp.agency,
      gp.description,
      gp.target,
      gp.category,
      gp.start_date::text,
      gp.end_date::text,
      gp.published_date::text,
      gp.original_url,
      gp.application_url,
      gp.keywords,
      gp.collected_at::text,
      gp.last_collected_at::text,
      raw.raw_payload
    from public.government_programs gp
    join public.government_program_raw_payloads raw on raw.program_id = gp.id
    where gp.source = 'bizinfo' and gp.source_id = any($1::text[])
    order by gp.source_id
  `, [sourceIds]);
  return result.rows;
}

function assertStoredPrograms(
  programs: NormalizedGovernmentProgram[],
  rawRecords: Array<{ sourceId: string; rawPayload: BizinfoRawItem }>,
  rows: StoredProgram[],
) {
  const programById = new Map(programs.map((program) => [program.sourceId, program]));
  const rawById = new Map(rawRecords.map((record) => [record.sourceId, record.rawPayload]));

  for (const row of rows) {
    const expected = programById.get(row.source_id);
    assert.ok(expected, `정규화 결과가 있어야 합니다: ${row.source_id}`);
    assert.equal(row.source, "bizinfo");
    assert.equal(row.title, expected.title);
    assert.equal(row.ministry, expected.ministry);
    assert.equal(row.agency, expected.agency);
    assert.equal(row.description, expected.description);
    assert.equal(row.target, expected.target);
    assert.equal(row.category, expected.category);
    assertSameInstant(row.start_date, expected.startDate);
    assertSameInstant(row.end_date, expected.endDate);
    assert.equal(row.published_date, expected.publishedDate);
    assert.equal(row.original_url, expected.originalUrl);
    assert.equal(row.application_url, expected.applicationUrl);
    assert.deepEqual(row.keywords, expected.keywords);
    assert.deepEqual(row.raw_payload, rawById.get(row.source_id));
  }
}

function assertSameInstant(actual: string | null, expected: string | null) {
  if (actual === null || expected === null) {
    assert.equal(actual, expected);
    return;
  }
  assert.equal(new Date(actual).toISOString(), new Date(expected).toISOString());
}

function assertSyncResult(
  result: Awaited<ReturnType<typeof syncSourcePage<BizinfoRawItem, { page: number; pageSize: number }>>>,
  expected: { inserted: number; updated: number; unchanged: number },
) {
  assert.equal(result.source, "bizinfo");
  assert.equal(result.fetched_count, 5);
  assert.equal(result.inserted_count, expected.inserted);
  assert.equal(result.updated_count, expected.updated);
  assert.equal(result.unchanged_count, expected.unchanged);
  assert.equal(result.failed_count, 0);
  assert.equal(result.status, "success");
}

function summarizeSync(result: {
  source: string;
  fetched_count: number;
  inserted_count: number;
  updated_count: number;
  unchanged_count: number;
  failed_count: number;
  started_at: string;
  finished_at: string;
  status: string;
}) {
  return {
    source: result.source,
    fetched_count: result.fetched_count,
    inserted_count: result.inserted_count,
    updated_count: result.updated_count,
    unchanged_count: result.unchanged_count,
    failed_count: result.failed_count,
    started_at: result.started_at,
    finished_at: result.finished_at,
    status: result.status,
  };
}
