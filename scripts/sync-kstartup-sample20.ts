import assert from "node:assert/strict";
import pg from "pg";
import { requireServerEnv } from "./env.ts";
import {
  KstartupAdapter,
  type KstartupQuery,
  type KstartupRawItem,
} from "../lib/sources/kstartup.ts";
import {
  createServerPostgresPool,
  PostgresGovernmentProgramRepository,
} from "../lib/persistence/postgres-program-repository.ts";
import { createStaticSourcePage, syncSourcePage } from "../lib/sync/sync-source.ts";

const { Client } = pg;
const connectionString = requireServerEnv("SUPABASE_DATABASE_URL");
const pool = createServerPostgresPool(connectionString);
const repository = new PostgresGovernmentProgramRepository<KstartupRawItem>(pool);
const adapter = new KstartupAdapter();
const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
  application_name: "government-support-dashboard-kstartup-sample20",
});

type CountRow = {
  total_count: string;
  bizinfo_count: string;
  kstartup_count: string;
};

type CollectedRow = {
  source_id: string;
  collected_at: Date;
  last_collected_at: Date;
};

const query: KstartupQuery = { page: 1, pageSize: 20 };

await client.connect();
try {
  const beforeCounts = await getCounts();
  assert.equal(Number(beforeCounts.bizinfo_count), 20, "기존 기업마당 20건이 보존되어야 합니다.");
  assert.equal(Number(beforeCounts.kstartup_count), 0, "최초 실행 전 K-Startup 데이터는 0건이어야 합니다.");

  const bizinfoFingerprintBefore = await getBizinfoFingerprint();
  const actualPage = await adapter.fetchPrograms(query);
  assert.equal(actualPage.programs.length, 20, "실제 K-Startup 공고 20건이 정규화되어야 합니다.");
  assert.equal(actualPage.rawRecords.length, 20, "실제 원본 payload 20건이 있어야 합니다.");
  assert.equal(actualPage.issues.length, 0, "실제 20건에 정규화 issue가 없어야 합니다.");
  assert.equal(new Set(actualPage.programs.map((program) => program.sourceId)).size, 20);

  const snapshotSource = createStaticSourcePage<KstartupRawItem, KstartupQuery>(
    "kstartup",
    actualPage,
  );

  const first = await syncSourcePage(snapshotSource, repository, query);
  assert.deepEqual(
    summarize(first),
    { inserted_count: 20, updated_count: 0, unchanged_count: 0, failed_count: 0 },
    "K-Startup 최초 동기화 결과가 예상과 다릅니다.",
  );

  const firstCollected = await getKstartupCollectedRows();
  assert.equal(firstCollected.length, 20);

  const second = await syncSourcePage(snapshotSource, repository, query);
  assert.deepEqual(
    summarize(second),
    { inserted_count: 0, updated_count: 0, unchanged_count: 20, failed_count: 0 },
    "동일 snapshot 재동기화는 20건 모두 unchanged여야 합니다.",
  );

  const afterCounts = await getCounts();
  const secondCollected = await getKstartupCollectedRows();
  const bizinfoFingerprintAfter = await getBizinfoFingerprint();

  assert.equal(Number(afterCounts.total_count), 40);
  assert.equal(Number(afterCounts.bizinfo_count), 20);
  assert.equal(Number(afterCounts.kstartup_count), 20);
  assert.equal(bizinfoFingerprintAfter, bizinfoFingerprintBefore, "기업마당 데이터가 변경되었습니다.");
  assert.deepEqual(
    secondCollected.map((row) => [row.source_id, row.collected_at.toISOString()]),
    firstCollected.map((row) => [row.source_id, row.collected_at.toISOString()]),
    "재동기화 후 최초 collected_at이 변경되었습니다.",
  );

  const integrity = await client.query<{
    distinct_source_ids: string;
    raw_payloads: string;
    invalid_published_dates: string;
    invalid_ministries: string;
    invalid_collection_order: string;
  }>(`
    select
      count(distinct gp.source_id)::text as distinct_source_ids,
      count(raw.program_id)::text as raw_payloads,
      count(*) filter (where gp.published_date is not null)::text as invalid_published_dates,
      count(*) filter (where gp.ministry is not null)::text as invalid_ministries,
      count(*) filter (where gp.last_collected_at < gp.collected_at)::text as invalid_collection_order
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
    where gp.source = 'kstartup'
  `);
  const integrityRow = integrity.rows[0];
  assert.equal(Number(integrityRow.distinct_source_ids), 20);
  assert.equal(Number(integrityRow.raw_payloads), 20);
  assert.equal(Number(integrityRow.invalid_published_dates), 0);
  assert.equal(Number(integrityRow.invalid_ministries), 0);
  assert.equal(Number(integrityRow.invalid_collection_order), 0);

  const logs = await client.query<{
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
    limit 2
  `);
  assert.equal(logs.rows.length, 2);
  assert.deepEqual(logs.rows[0], {
    fetched_count: 20,
    new_count: 0,
    updated_count: 0,
    unchanged_count: 20,
    status: "success",
  });
  assert.deepEqual(logs.rows[1], {
    fetched_count: 20,
    new_count: 20,
    updated_count: 0,
    unchanged_count: 0,
    status: "success",
  });

  console.log(JSON.stringify({
    status: "passed",
    actual_api_records: actualPage.programs.length,
    source_ids: actualPage.programs.map((program) => program.sourceId),
    first_sync: compact(first),
    second_sync: compact(second),
    database: {
      total_programs: Number(afterCounts.total_count),
      bizinfo_programs: Number(afterCounts.bizinfo_count),
      kstartup_programs: Number(afterCounts.kstartup_count),
      kstartup_distinct_source_ids: Number(integrityRow.distinct_source_ids),
      kstartup_raw_payloads: Number(integrityRow.raw_payloads),
      published_date_null_count: 20,
      ministry_null_count: 20,
      collected_at_preserved: true,
      bizinfo_unchanged: true,
    },
  }, null, 2));
} finally {
  await client.end();
  await pool.end();
}

async function getCounts(): Promise<CountRow> {
  const result = await client.query<CountRow>(`
    select
      count(*)::text as total_count,
      count(*) filter (where source = 'bizinfo')::text as bizinfo_count,
      count(*) filter (where source = 'kstartup')::text as kstartup_count
    from public.government_programs
  `);
  return result.rows[0];
}

async function getBizinfoFingerprint(): Promise<string> {
  const result = await client.query<{ fingerprint: string }>(`
    select md5(coalesce(jsonb_agg(
      jsonb_build_object(
        'program', to_jsonb(gp),
        'raw_payload', raw.raw_payload
      ) order by gp.source_id
    )::text, '[]')) as fingerprint
    from public.government_programs gp
    left join public.government_program_raw_payloads raw on raw.program_id = gp.id
    where gp.source = 'bizinfo'
  `);
  return result.rows[0].fingerprint;
}

async function getKstartupCollectedRows(): Promise<CollectedRow[]> {
  const result = await client.query<CollectedRow>(`
    select source_id, collected_at, last_collected_at
    from public.government_programs
    where source = 'kstartup'
    order by source_id
  `);
  return result.rows;
}

function summarize(result: Awaited<ReturnType<typeof syncSourcePage>>) {
  return {
    inserted_count: result.inserted_count,
    updated_count: result.updated_count,
    unchanged_count: result.unchanged_count,
    failed_count: result.failed_count,
  };
}

function compact(result: Awaited<ReturnType<typeof syncSourcePage>>) {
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
