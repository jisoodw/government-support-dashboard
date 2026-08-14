import "server-only";

import type { GovernmentProgramRepository } from "../persistence/types.ts";
import type { SourcePageResult, SourceQuery } from "../sources/types.ts";
import { persistSourcePage, type SyncResult, type SyncSource } from "./sync-source.ts";

export type InitialSyncMode = "sample" | "full";
export type InitialSyncRunStatus = "running" | "completed" | "partial" | "failed";

export type InitialSyncRun = {
  id: string;
  source: string;
  mode: InitialSyncMode;
  totalCount: number;
  targetCount: number;
  pageSize: number;
  currentPage: number;
  nextPage: number;
  processedCount: number;
  insertedCount: number;
  updatedCount: number;
  unchangedCount: number;
  failedCount: number;
  startedAt: string;
  finishedAt: string | null;
  status: InitialSyncRunStatus;
  lastError: string | null;
};

export type InitialSyncPageLog = {
  runId: string;
  source: string;
  pageNumber: number;
  attempts: number;
  result: SyncResult;
};

export interface InitialSyncProgressStore {
  createRun(input: {
    source: string;
    mode: InitialSyncMode;
    totalCount: number;
    targetCount: number;
    pageSize: number;
  }): Promise<InitialSyncRun>;
  getRun(runId: string): Promise<InitialSyncRun | null>;
  recordPage(input: InitialSyncPageLog): Promise<InitialSyncRun>;
  finishRun(runId: string, status: "completed" | "partial"): Promise<InitialSyncRun>;
  failRun(runId: string, error: string): Promise<InitialSyncRun>;
}

export type RetryPolicy = {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
};

export type InitialSyncOptions<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
> = {
  source: SyncSource<TRaw, TQuery>;
  repository: GovernmentProgramRepository<TRaw>;
  progressStore: InitialSyncProgressStore;
  createQuery: (page: number, pageSize: number) => TQuery;
  pageSize: number;
  maxRecords?: number;
  resumeRunId?: string;
  requestDelayMs?: number;
  retryPolicy?: RetryPolicy;
  sleep?: (milliseconds: number) => Promise<void>;
  onProgress?: (run: InitialSyncRun, page: SyncResult) => void;
};

export async function runInitialSync<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
>(options: InitialSyncOptions<TRaw, TQuery>): Promise<InitialSyncRun> {
  const sleep = options.sleep ?? wait;
  const retryPolicy = options.retryPolicy ?? {
    maxAttempts: 3,
    baseDelayMs: 1_000,
    maxDelayMs: 8_000,
  };
  const requestDelayMs = options.requestDelayMs ?? 350;
  let firstPage: SourcePageResult<TRaw> | undefined;
  let firstPageAttempts = 1;
  let run: InitialSyncRun;

  if (options.resumeRunId) {
    const resumed = await options.progressStore.getRun(options.resumeRunId);
    if (!resumed) throw new Error(`Initial Sync run을 찾지 못했습니다: ${options.resumeRunId}`);
    if (resumed.source !== options.source.source) {
      throw new Error(`resume source가 다릅니다: ${resumed.source}`);
    }
    if (resumed.pageSize !== options.pageSize) {
      throw new Error(`resume pageSize는 최초 실행값 ${resumed.pageSize}를 사용해야 합니다.`);
    }
    if (resumed.status === "completed" || resumed.status === "partial") {
      return resumed;
    }
    run = resumed;
  } else {
    const first = await retryOperation(
      () => options.source.fetchPrograms(options.createQuery(1, options.pageSize)),
      retryPolicy,
      sleep,
    );
    firstPage = first.value;
    firstPageAttempts = first.attempts;
    const totalCount = firstPage.pagination.totalCount;
    const targetCount = Math.min(options.maxRecords ?? totalCount, totalCount);
    if (targetCount < 1) throw new Error(`${options.source.source} API total_count가 0입니다.`);
    if (targetCount < totalCount && targetCount % options.pageSize !== 0) {
      throw new Error("sample maxRecords는 pageSize의 배수여야 합니다.");
    }
    run = await options.progressStore.createRun({
      source: options.source.source,
      mode: options.maxRecords ? "sample" : "full",
      totalCount,
      targetCount,
      pageSize: options.pageSize,
    });
  }

  const lastPage = Math.ceil(run.targetCount / run.pageSize);
  for (let pageNumber = run.nextPage; pageNumber <= lastPage; pageNumber += 1) {
    const pageStartedAt = new Date().toISOString();
    let attempts = pageNumber === 1 && firstPage ? firstPageAttempts : 1;
    let page: SourcePageResult<TRaw>;

    try {
      if (pageNumber === 1 && firstPage) {
        page = firstPage;
      } else {
        const fetched = await retryOperation(
          () => options.source.fetchPrograms(
            options.createQuery(pageNumber, run.pageSize),
          ),
          retryPolicy,
          sleep,
        );
        page = fetched.value;
        attempts = fetched.attempts;
      }
    } catch (error) {
      const failedResult = createFetchFailureResult(
        options.source.source,
        pageStartedAt,
        error,
      );
      await options.repository.writeSyncLog({
        source: options.source.source,
        startedAt: failedResult.started_at,
        finishedAt: failedResult.finished_at,
        status: "failed",
        fetchedCount: 0,
        insertedCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        errorMessage: JSON.stringify(failedResult.failures),
      });
      await options.progressStore.recordPage({
        runId: run.id,
        source: run.source,
        pageNumber,
        attempts: retryPolicy.maxAttempts,
        result: failedResult,
      });
      return options.progressStore.failRun(run.id, safeErrorMessage(error));
    }

    if (page.pagination.totalCount !== run.totalCount) {
      const message =
        `API total_count가 실행 중 ${run.totalCount}에서 ` +
        `${page.pagination.totalCount}(으)로 변경되었습니다.`;
      return options.progressStore.failRun(run.id, message);
    }

    const result = await persistSourcePage(
      options.source.source,
      options.repository,
      page,
      pageStartedAt,
    );
    run = await options.progressStore.recordPage({
      runId: run.id,
      source: run.source,
      pageNumber,
      attempts,
      result,
    });
    options.onProgress?.(run, result);

    if (result.status === "failed") {
      return options.progressStore.failRun(
        run.id,
        result.failures[0]?.message ?? "page 저장에 실패했습니다.",
      );
    }
    if (pageNumber < lastPage && requestDelayMs > 0) {
      await sleep(requestDelayMs);
    }
  }

  return options.progressStore.finishRun(
    run.id,
    run.failedCount > 0 ? "partial" : "completed",
  );
}

export async function retryOperation<T>(
  operation: () => Promise<T>,
  policy: RetryPolicy,
  sleep: (milliseconds: number) => Promise<void> = wait,
): Promise<{ value: T; attempts: number }> {
  if (policy.maxAttempts < 1) throw new RangeError("maxAttempts는 1 이상이어야 합니다.");
  let lastError: unknown;

  for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
    try {
      return { value: await operation(), attempts: attempt };
    } catch (error) {
      lastError = error;
      if (!isRetryable(error) || attempt === policy.maxAttempts) throw error;
      const delay = Math.min(
        policy.baseDelayMs * 2 ** (attempt - 1),
        policy.maxDelayMs,
      );
      await sleep(delay);
    }
  }

  throw lastError;
}

function createFetchFailureResult(
  source: string,
  startedAt: string,
  error: unknown,
): SyncResult {
  const finishedAt = new Date().toISOString();
  return {
    source,
    fetched_count: 0,
    inserted_count: 0,
    updated_count: 0,
    unchanged_count: 0,
    failed_count: 1,
    started_at: startedAt,
    finished_at: finishedAt,
    status: "failed",
    failures: [{
      sourceId: null,
      code: "SOURCE_FETCH_FAILED",
      message: safeErrorMessage(error),
    }],
  };
}

function isRetryable(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  return "retryable" in error && error.retryable === true;
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : "알 수 없는 오류";
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
