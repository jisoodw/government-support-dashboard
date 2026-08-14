import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const migrationDirectory = fileURLToPath(new URL("../supabase/migrations/", import.meta.url));
const migrationFiles = (await readdir(migrationDirectory))
  .filter((name) => name.endsWith(".sql"))
  .sort();
const migrationSql = (
  await Promise.all(
    migrationFiles.map((name) => readFile(`${migrationDirectory}/${name}`, "utf8")),
  )
).join("\n");
const db = new PGlite();

// Supabase에 기본 제공되는 역할을 격리된 검증 DB에만 생성합니다.
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
`);

await db.exec(migrationSql);

await db.exec(`
  insert into public.data_sources (code, display_name, provider_name)
  values ('nipa', 'NIPA', '정보통신산업진흥원');

  insert into public.government_programs (
    source, source_id, title, published_date, end_date, original_url,
    collected_at, last_collected_at, is_ongoing
  )
  values
    ('bizinfo', 'published-today', '원본 등록일이 오늘인 공고', '2026-08-12', '2026-08-20 23:59:59+09', 'https://example.test/1', '2026-08-10 10:00+09', '2026-08-10 10:00+09', false),
    ('bizinfo', 'closes-today', '오늘 처음 수집됐지만 어제 등록된 공고', '2026-08-11', '2026-08-12 23:59:59+09', 'https://example.test/2', '2026-08-12 09:00+09', '2026-08-12 09:00+09', false),
    ('kstartup', 'closes-tomorrow', '내일 마감 공고', '2026-08-01', '2026-08-13 18:00:00+09', 'https://example.test/3', now(), now(), false),
    ('kstartup', 'closes-day-7', '7일 경계 마감 공고', '2026-08-01', '2026-08-19 23:59:59+09', 'https://example.test/4', now(), now(), false),
    ('kstartup', 'expired', '이미 종료된 공고', '2026-08-01', '2026-08-11 23:59:59+09', 'https://example.test/5', now(), now(), false),
    ('nipa', 'future-source', '향후 추가 소스 공고', '2026-08-01', null, 'https://example.test/6', now(), now(), true),
    ('bizinfo', 'utc-boundary', 'UTC로는 오늘이지만 서울에서는 내일 마감', '2026-08-01', '2026-08-12 15:00:00+00', 'https://example.test/7', now(), now(), false);
`);

const metricsResult = await db.query(
  "select * from public.get_dashboard_metrics($1::date)",
  ["2026-08-12"],
);
const metrics = metricsResult.rows[0];

assert.equal(metrics.total_programs, 7, "전체 사업 수가 일치해야 합니다.");
assert.equal(metrics.active_programs, 6, "종료된 사업만 활성 사업에서 제외해야 합니다.");
assert.equal(
  metrics.today_new_programs,
  1,
  "오늘 신규공고는 collected_at이 아닌 published_date로 계산해야 합니다.",
);
assert.equal(metrics.today_closing_programs, 1, "end_date가 오늘인 사업만 집계해야 합니다.");
assert.equal(
  metrics.closing_within_7_days_programs,
  3,
  "서울 날짜로 변환한 뒤 오늘을 제외한 내일~7일 경계의 사업만 집계해야 합니다.",
);

const beforeUpdate = await db.query(
  "select collected_at from public.government_programs where source_id = 'published-today'",
);
await db.exec(`
  update public.government_programs
  set collected_at = '2030-01-01 00:00:00+09',
      last_collected_at = '2030-01-01 00:00:00+09'
  where source_id = 'published-today';
`);
const afterUpdate = await db.query(
  "select collected_at from public.government_programs where source_id = 'published-today'",
);
assert.equal(
  String(afterUpdate.rows[0].collected_at),
  String(beforeUpdate.rows[0].collected_at),
  "최초 수집 시각 collected_at은 update로 변경되면 안 됩니다.",
);

await assert.rejects(
  db.exec(`
    insert into public.government_programs
      (source, source_id, title, original_url)
    values
      ('bizinfo', 'published-today', '중복 공고', 'https://example.test/duplicate');
  `),
  /unique|duplicate/i,
  "source + source_id 중복을 DB가 거부해야 합니다.",
);

const aiColumns = await db.query(`
  select column_name
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'government_programs'
    and column_name like 'ai_%';
`);
assert.equal(aiColumns.rows.length, 0, "AI 필드는 원본 공고 테이블과 분리되어야 합니다.");

const schemaChecks = await db.query(`
  select
    to_regclass('public.government_program_raw_payloads') is not null as has_raw_table,
    to_regclass('public.program_ai_analyses') is not null as has_ai_table,
    to_regclass('public.program_classifications') is not null as has_classification_table,
    to_regclass('public.sync_logs') is not null as has_sync_logs,
    to_regclass('public.initial_sync_runs') is not null as has_initial_sync_runs,
    to_regclass('public.initial_sync_pages') is not null as has_initial_sync_pages;
`);
assert.deepEqual(schemaChecks.rows[0], {
  has_raw_table: true,
  has_ai_table: true,
  has_classification_table: true,
  has_sync_logs: true,
  has_initial_sync_runs: true,
  has_initial_sync_pages: true,
});

const syncLogColumns = await db.query(`
  select column_name
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'sync_logs'
    and column_name = 'unchanged_count';
`);
assert.equal(syncLogColumns.rows.length, 1, "unchanged_count 컬럼이 있어야 합니다.");

const rlsChecks = await db.query(`
  select count(*)::int as enabled_count
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in (
      'data_sources',
      'government_programs',
      'government_program_raw_payloads',
      'program_classifications',
      'program_ai_analyses',
      'sync_logs'
      ,'initial_sync_runs'
      ,'initial_sync_pages'
    )
    and c.relrowsecurity;
`);
assert.equal(rlsChecks.rows[0].enabled_count, 8, "모든 public 테이블에 RLS가 활성화되어야 합니다.");

console.log(
  JSON.stringify(
    {
      status: "passed",
      migrations: migrationFiles,
      checks: {
        tables: 8,
        rlsEnabledTables: 8,
        sourceExtensibility: "nipa fixture inserted",
        uniqueSourceId: "enforced",
        collectedAtImmutable: true,
        aiDataSeparated: true,
        metrics: {
          asOfDate: "2026-08-12",
          timeZone: "Asia/Seoul",
          ...metrics,
        },
      },
    },
    null,
    2,
  ),
);

await db.close();
