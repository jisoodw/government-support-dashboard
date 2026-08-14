import "server-only";

import pg, { type Pool, type PoolClient } from "pg";
import {
  CLASSIFICATION_RULE_VERSION,
  classifyProgram,
} from "../classification/rules.ts";
import type { NormalizedGovernmentProgram } from "../types/government-program.ts";
import type {
  GovernmentProgramRepository,
  ProgramBatchUpsertResult,
  ProgramPersistenceItem,
  ProgramUpsertResult,
  SyncLogInput,
} from "./types.ts";

const { Pool: PgPool } = pg;

export function createServerPostgresPool(connectionString?: string): Pool {
  const databaseUrl = connectionString ?? process.env.SUPABASE_DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("SUPABASE_DATABASE_URL 환경변수가 설정되지 않았습니다.");
  }

  return new PgPool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    application_name: "government-support-dashboard",
  });
}

export class PostgresGovernmentProgramRepository<TRaw extends Record<string, unknown>>
  implements GovernmentProgramRepository<TRaw>
{
  constructor(private readonly pool: Pool) {}

  async upsertProgram(
    program: NormalizedGovernmentProgram,
    rawPayload: TRaw,
  ): Promise<ProgramUpsertResult> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const result = await upsertProgramWithClient(client, program, rawPayload);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  async upsertPrograms(
    items: ProgramPersistenceItem<TRaw>[],
  ): Promise<ProgramBatchUpsertResult[]> {
    if (items.length === 0) return [];

    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const results = await upsertProgramBatchWithClient(client, items);
      await client.query("commit");
      return results;
    } catch {
      await client.query("rollback");
    } finally {
      client.release();
    }

    // 예상하지 못한 한 건의 DB 제약 오류가 page 전체를 막지 않도록 개별 저장으로 격리합니다.
    const fallbackResults: ProgramBatchUpsertResult[] = [];
    for (const item of items) {
      try {
        fallbackResults.push({
          sourceId: item.program.sourceId,
          result: await this.upsertProgram(item.program, item.rawPayload),
        });
      } catch (error) {
        fallbackResults.push({
          sourceId: item.program.sourceId,
          error: safeErrorMessage(error),
        });
      }
    }
    return fallbackResults;
  }

  async writeSyncLog(input: SyncLogInput): Promise<void> {
    await this.pool.query(
      `
        insert into public.sync_logs (
          source, started_at, finished_at, status,
          fetched_count, new_count, updated_count, unchanged_count, error_message
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
      [
        input.source,
        input.startedAt,
        input.finishedAt,
        input.status,
        input.fetchedCount,
        input.insertedCount,
        input.updatedCount,
        input.unchangedCount,
        input.errorMessage,
      ],
    );
  }
}

type ExistingBatchRow = {
  source_id: string;
  id: string;
  collected_at: Date;
  content_changed: boolean;
};

type UpsertedBatchRow = {
  source_id: string;
  id: string;
  collected_at: Date;
};

const BATCH_INPUT_COLUMNS = `
  ordinal integer,
  source text,
  source_id text,
  title text,
  category text,
  ministry text,
  agency text,
  description text,
  target text,
  region text,
  support_type text,
  support_amount text,
  application_method text,
  contact_info text,
  start_date timestamptz,
  end_date timestamptz,
  published_date date,
  updated_date timestamptz,
  original_url text,
  application_url text,
  original_text text,
  raw_application_period text,
  keywords text[],
  is_ongoing boolean,
  collected_at timestamptz,
  last_collected_at timestamptz,
  raw_payload jsonb
  ,classified_categories text[]
`;

async function upsertProgramBatchWithClient<TRaw extends Record<string, unknown>>(
  client: PoolClient,
  items: ProgramPersistenceItem<TRaw>[],
): Promise<ProgramBatchUpsertResult[]> {
  const inputJson = JSON.stringify(items.map(({ program, rawPayload }, ordinal) => ({
    ordinal,
    source: program.source,
    source_id: program.sourceId,
    title: program.title,
    category: program.category,
    ministry: program.ministry,
    agency: program.agency,
    description: program.description,
    target: program.target,
    region: program.region,
    support_type: program.supportType,
    support_amount: program.supportAmount,
    application_method: program.applicationMethod,
    contact_info: program.contactInfo,
    start_date: program.startDate,
    end_date: program.endDate,
    published_date: program.publishedDate,
    updated_date: program.sourceUpdatedDate,
    original_url: program.originalUrl,
    application_url: program.applicationUrl,
    original_text: program.originalText,
    raw_application_period: program.rawApplicationPeriod,
    keywords: program.keywords,
    is_ongoing: program.isOngoing,
    collected_at: program.collectedAt,
    last_collected_at: program.lastCollectedAt,
    raw_payload: rawPayload,
    classified_categories: classifyProgram(program),
  })));

  const existing = await client.query<ExistingBatchRow>(`
    with input as materialized (
      select * from jsonb_to_recordset($1::jsonb) as i(${BATCH_INPUT_COLUMNS})
    )
    select
      i.source_id,
      gp.id,
      gp.collected_at,
      (
        gp.title is distinct from i.title or
        gp.category is distinct from i.category or
        gp.ministry is distinct from i.ministry or
        gp.agency is distinct from i.agency or
        gp.description is distinct from i.description or
        gp.target is distinct from i.target or
        gp.region is distinct from i.region or
        gp.support_type is distinct from i.support_type or
        gp.support_amount is distinct from i.support_amount or
        gp.application_method is distinct from i.application_method or
        gp.contact_info is distinct from i.contact_info or
        gp.start_date is distinct from i.start_date or
        gp.end_date is distinct from i.end_date or
        gp.published_date is distinct from i.published_date or
        gp.updated_date is distinct from i.updated_date or
        gp.original_url is distinct from i.original_url or
        gp.application_url is distinct from i.application_url or
        gp.original_text is distinct from i.original_text or
        gp.raw_application_period is distinct from i.raw_application_period or
        gp.keywords is distinct from i.keywords or
        gp.is_ongoing is distinct from i.is_ongoing
      ) as content_changed
    from input i
    join public.government_programs gp
      on gp.source = i.source and gp.source_id = i.source_id
    for update of gp
  `, [inputJson]);

  const upserted = await client.query<UpsertedBatchRow>(`
    with input as materialized (
      select * from jsonb_to_recordset($1::jsonb) as i(${BATCH_INPUT_COLUMNS})
    ), upserted as (
      insert into public.government_programs (
        source, source_id, title, category, ministry, agency, description,
        target, region, support_type, support_amount, application_method,
        contact_info, start_date, end_date, published_date, updated_date,
        original_url, application_url, original_text, raw_application_period,
        keywords, is_ongoing, collected_at, last_collected_at
      )
      select
        source, source_id, title, category, ministry, agency, description,
        target, region, support_type, support_amount, application_method,
        contact_info, start_date, end_date, published_date, updated_date,
        original_url, application_url, original_text, raw_application_period,
        keywords, is_ongoing, collected_at, last_collected_at
      from input
      order by ordinal
      on conflict (source, source_id) do update set
        title = excluded.title,
        category = excluded.category,
        ministry = excluded.ministry,
        agency = excluded.agency,
        description = excluded.description,
        target = excluded.target,
        region = excluded.region,
        support_type = excluded.support_type,
        support_amount = excluded.support_amount,
        application_method = excluded.application_method,
        contact_info = excluded.contact_info,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        published_date = excluded.published_date,
        updated_date = excluded.updated_date,
        original_url = excluded.original_url,
        application_url = excluded.application_url,
        original_text = excluded.original_text,
        raw_application_period = excluded.raw_application_period,
        keywords = excluded.keywords,
        is_ongoing = excluded.is_ongoing,
        last_collected_at = excluded.last_collected_at
      returning id, source, source_id, collected_at
    ), raw_upserted as (
      insert into public.government_program_raw_payloads (
        program_id, raw_payload, fetched_at
      )
      select u.id, i.raw_payload, i.last_collected_at
      from upserted u
      join input i on i.source = u.source and i.source_id = u.source_id
      on conflict (program_id) do update set
        raw_payload = excluded.raw_payload,
        fetched_at = excluded.fetched_at
      returning program_id
    ), classified as (
      insert into public.program_classifications (
        program_id, categories, rule_version, classified_at
      )
      select u.id, i.classified_categories, $2, i.last_collected_at
      from upserted u
      join input i on i.source = u.source and i.source_id = u.source_id
      on conflict (program_id) do update set
        categories = excluded.categories,
        rule_version = excluded.rule_version,
        classified_at = excluded.classified_at
      returning program_id
    )
    select u.source_id, u.id, u.collected_at
    from upserted u
    join raw_upserted r on r.program_id = u.id
    join classified c on c.program_id = u.id
  `, [inputJson, CLASSIFICATION_RULE_VERSION]);

  const existingBySourceId = new Map(existing.rows.map((row) => [row.source_id, row]));
  const upsertedBySourceId = new Map(upserted.rows.map((row) => [row.source_id, row]));

  return items.map(({ program }) => {
    const row = upsertedBySourceId.get(program.sourceId);
    if (!row) {
      return { sourceId: program.sourceId, error: "batch upsert 결과가 없습니다." };
    }
    const before = existingBySourceId.get(program.sourceId);
    return {
      sourceId: program.sourceId,
      result: {
        action: !before ? "inserted" : before.content_changed ? "updated" : "unchanged",
        programId: row.id,
        collectedAt: row.collected_at.toISOString(),
      },
    };
  });
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : "알 수 없는 저장 오류";
}

async function upsertProgramWithClient<TRaw extends Record<string, unknown>>(
  client: PoolClient,
  program: NormalizedGovernmentProgram,
  rawPayload: TRaw,
): Promise<ProgramUpsertResult> {
  const values = [
    program.source,
    program.sourceId,
    program.title,
    program.category,
    program.ministry,
    program.agency,
    program.description,
    program.target,
    program.region,
    program.supportType,
    program.supportAmount,
    program.applicationMethod,
    program.contactInfo,
    program.startDate,
    program.endDate,
    program.publishedDate,
    program.sourceUpdatedDate,
    program.originalUrl,
    program.applicationUrl,
    program.originalText,
    program.rawApplicationPeriod,
    program.keywords,
    program.isOngoing,
    program.collectedAt,
    program.lastCollectedAt,
    JSON.stringify(rawPayload),
  ];

  const existing = await client.query<{
    id: string;
    collected_at: Date;
    content_changed: boolean;
  }>(
    `
      select
        gp.id,
        gp.collected_at,
        (
          gp.title is distinct from $3::text or
          gp.category is distinct from $4::text or
          gp.ministry is distinct from $5::text or
          gp.agency is distinct from $6::text or
          gp.description is distinct from $7::text or
          gp.target is distinct from $8::text or
          gp.region is distinct from $9::text or
          gp.support_type is distinct from $10::text or
          gp.support_amount is distinct from $11::text or
          gp.application_method is distinct from $12::text or
          gp.contact_info is distinct from $13::text or
          gp.start_date is distinct from $14::timestamptz or
          gp.end_date is distinct from $15::timestamptz or
          gp.published_date is distinct from $16::date or
          gp.updated_date is distinct from $17::timestamptz or
          gp.original_url is distinct from $18::text or
          gp.application_url is distinct from $19::text or
          gp.original_text is distinct from $20::text or
          gp.raw_application_period is distinct from $21::text or
          gp.keywords is distinct from $22::text[] or
          gp.is_ongoing is distinct from $23::boolean
        ) as content_changed
      from public.government_programs gp
      where gp.source = $1 and gp.source_id = $2
      for update of gp
    `,
    values.slice(0, 23),
  );

  const upserted = await client.query<{ id: string; collected_at: Date }>(
    `
      insert into public.government_programs (
        source, source_id, title, category, ministry, agency, description,
        target, region, support_type, support_amount, application_method,
        contact_info, start_date, end_date, published_date, updated_date,
        original_url, application_url, original_text, raw_application_period,
        keywords, is_ongoing, collected_at, last_collected_at
      )
      values (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12,
        $13, $14, $15, $16, $17,
        $18, $19, $20, $21,
        $22, $23, $24, $25
      )
      on conflict (source, source_id) do update set
        title = excluded.title,
        category = excluded.category,
        ministry = excluded.ministry,
        agency = excluded.agency,
        description = excluded.description,
        target = excluded.target,
        region = excluded.region,
        support_type = excluded.support_type,
        support_amount = excluded.support_amount,
        application_method = excluded.application_method,
        contact_info = excluded.contact_info,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        published_date = excluded.published_date,
        updated_date = excluded.updated_date,
        original_url = excluded.original_url,
        application_url = excluded.application_url,
        original_text = excluded.original_text,
        raw_application_period = excluded.raw_application_period,
        keywords = excluded.keywords,
        is_ongoing = excluded.is_ongoing,
        last_collected_at = excluded.last_collected_at
      returning id, collected_at
    `,
    values.slice(0, 25),
  );

  const row = upserted.rows[0];
  if (!row) throw new Error("지원사업 upsert 결과를 반환받지 못했습니다.");

  await client.query(
    `
      insert into public.government_program_raw_payloads (
        program_id, raw_payload, fetched_at
      )
      values ($1, $2::jsonb, $3)
      on conflict (program_id) do update set
        raw_payload = excluded.raw_payload,
        fetched_at = excluded.fetched_at
    `,
    [row.id, JSON.stringify(rawPayload), program.lastCollectedAt],
  );

  await client.query(
    `
      insert into public.program_classifications (
        program_id, categories, rule_version, classified_at
      )
      values ($1, $2::text[], $3, $4)
      on conflict (program_id) do update set
        categories = excluded.categories,
        rule_version = excluded.rule_version,
        classified_at = excluded.classified_at
    `,
    [
      row.id,
      classifyProgram(program),
      CLASSIFICATION_RULE_VERSION,
      program.lastCollectedAt,
    ],
  );

  return {
    action:
      existing.rowCount === 0
        ? "inserted"
        : existing.rows[0].content_changed
          ? "updated"
          : "unchanged",
    programId: row.id,
    collectedAt: row.collected_at.toISOString(),
  };
}
