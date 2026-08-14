import "server-only";

import type { NormalizedGovernmentProgram } from "../types/government-program.ts";
import type { SourceItemIssue, SourcePageResult, SourceQuery } from "../sources/types.ts";
import type {
  GovernmentProgramRepository,
  ProgramPersistenceItem,
} from "../persistence/types.ts";

export type SyncSource<TRaw extends Record<string, unknown>, TQuery extends SourceQuery> = {
  readonly source: string;
  fetchPrograms(query: TQuery): Promise<SourcePageResult<TRaw>>;
};

export type SyncFailure = {
  sourceId: string | null;
  code: string;
  message: string;
};

export type SyncResult = {
  source: string;
  fetched_count: number;
  inserted_count: number;
  updated_count: number;
  unchanged_count: number;
  failed_count: number;
  started_at: string;
  finished_at: string;
  status: "success" | "partial" | "failed";
  failures: SyncFailure[];
};

export async function syncSourcePage<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
>(
  source: SyncSource<TRaw, TQuery>,
  repository: GovernmentProgramRepository<TRaw>,
  query: TQuery,
): Promise<SyncResult> {
  const startedAt = new Date().toISOString();
  const fetchedCount = 0;
  const insertedCount = 0;
  const updatedCount = 0;
  const unchangedCount = 0;
  const failures: SyncFailure[] = [];

  try {
    const page = await source.fetchPrograms(query);
    return persistSourcePage(source.source, repository, page, startedAt);
  } catch (error) {
    failures.push({
      sourceId: null,
      code: "SOURCE_FETCH_FAILED",
      message: safeErrorMessage(error),
    });
  }

  const finishedAt = new Date().toISOString();
  const status = getStatus(insertedCount + updatedCount + unchangedCount, failures.length);
  const result: SyncResult = {
    source: source.source,
    fetched_count: fetchedCount,
    inserted_count: insertedCount,
    updated_count: updatedCount,
    unchanged_count: unchangedCount,
    failed_count: failures.length,
    started_at: startedAt,
    finished_at: finishedAt,
    status,
    failures,
  };

  await repository.writeSyncLog({
    source: source.source,
    startedAt,
    finishedAt,
    status,
    fetchedCount,
    insertedCount,
    updatedCount,
    unchangedCount,
    errorMessage: failures.length > 0 ? JSON.stringify(failures.slice(0, 20)) : null,
  });

  return result;
}

export async function persistSourcePage<TRaw extends Record<string, unknown>>(
  source: string,
  repository: GovernmentProgramRepository<TRaw>,
  page: SourcePageResult<TRaw>,
  startedAt = new Date().toISOString(),
): Promise<SyncResult> {
  const failures: SyncFailure[] = page.issues.map(issueToFailure);
  let insertedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;
  const rawBySourceId = new Map(
    page.rawRecords.map((record) => [record.sourceId, record.rawPayload]),
  );
  const items: ProgramPersistenceItem<TRaw>[] = [];

  for (const program of page.programs) {
    const rawPayload = rawBySourceId.get(program.sourceId);
    if (!rawPayload) {
      failures.push({
        sourceId: program.sourceId,
        code: "RAW_PAYLOAD_MISSING",
        message: "정규화 결과에 대응하는 원본 payload가 없습니다.",
      });
    } else {
      items.push({ program, rawPayload });
    }
  }

  if (repository.upsertPrograms) {
    const results = await repository.upsertPrograms(items);
    for (const batchResult of results) {
      if (batchResult.error || !batchResult.result) {
        failures.push({
          sourceId: batchResult.sourceId,
          code: "PERSISTENCE_FAILED",
          message: batchResult.error ?? "저장 결과가 없습니다.",
        });
      } else if (batchResult.result.action === "inserted") insertedCount += 1;
      else if (batchResult.result.action === "updated") updatedCount += 1;
      else unchangedCount += 1;
    }
  } else {
    for (const item of items) {
      try {
        const result = await repository.upsertProgram(item.program, item.rawPayload);
        if (result.action === "inserted") insertedCount += 1;
        else if (result.action === "updated") updatedCount += 1;
        else unchangedCount += 1;
      } catch (error) {
        failures.push({
          sourceId: item.program.sourceId,
          code: "PERSISTENCE_FAILED",
          message: safeErrorMessage(error),
        });
      }
    }
  }

  const finishedAt = new Date().toISOString();
  const status = getStatus(insertedCount + updatedCount + unchangedCount, failures.length);
  const result: SyncResult = {
    source,
    fetched_count: page.programs.length + page.issues.length,
    inserted_count: insertedCount,
    updated_count: updatedCount,
    unchanged_count: unchangedCount,
    failed_count: failures.length,
    started_at: startedAt,
    finished_at: finishedAt,
    status,
    failures,
  };

  await repository.writeSyncLog({
    source,
    startedAt,
    finishedAt,
    status,
    fetchedCount: result.fetched_count,
    insertedCount,
    updatedCount,
    unchangedCount,
    errorMessage: failures.length > 0 ? JSON.stringify(failures.slice(0, 20)) : null,
  });

  return result;
}

function issueToFailure(issue: SourceItemIssue): SyncFailure {
  return { sourceId: issue.sourceId, code: issue.code, message: issue.message };
}

function getStatus(successCount: number, failedCount: number): SyncResult["status"] {
  if (failedCount === 0) return "success";
  return successCount > 0 ? "partial" : "failed";
}

function safeErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "알 수 없는 오류";
  return error.message.slice(0, 500);
}

export function createStaticSourcePage<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
>(source: string, page: SourcePageResult<TRaw>): SyncSource<TRaw, TQuery> {
  return {
    source,
    async fetchPrograms() {
      return page;
    },
  };
}

export type { NormalizedGovernmentProgram };
