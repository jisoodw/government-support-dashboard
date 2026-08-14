import assert from "node:assert/strict";
import test from "node:test";
import type {
  GovernmentProgramRepository,
  ProgramBatchUpsertResult,
  ProgramPersistenceItem,
  ProgramUpsertResult,
  SyncLogInput,
} from "../lib/persistence/types.ts";
import type { SourcePageResult } from "../lib/sources/types.ts";
import type { NormalizedGovernmentProgram } from "../lib/types/government-program.ts";
import {
  retryOperation,
  runInitialSync,
  type InitialSyncPageLog,
  type InitialSyncProgressStore,
  type InitialSyncRun,
} from "../lib/sync/initial-sync.ts";

type Raw = Record<string, unknown>;
type Query = { page: number; pageSize: number };

test("일시 오류만 exponential backoff로 제한 횟수 재시도한다", async () => {
  const delays: number[] = [];
  let attempts = 0;
  const result = await retryOperation(
    async () => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error("temporary"), { retryable: true });
      return "ok";
    },
    { maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1_000 },
    async (delay) => { delays.push(delay); },
  );

  assert.deepEqual(result, { value: "ok", attempts: 3 });
  assert.deepEqual(delays, [100, 200]);
});

test("page별 저장과 checkpoint를 기록하고 완료된 다음 page부터 재개할 수 있다", async () => {
  const source = new FakeSource(6);
  const repository = new FakeRepository();
  const progress = new FakeProgressStore();
  const firstRun = await runInitialSync({
    source,
    repository,
    progressStore: progress,
    createQuery: (page, pageSize) => ({ page, pageSize }),
    pageSize: 2,
    maxRecords: 4,
    requestDelayMs: 0,
  });

  assert.equal(firstRun.status, "completed");
  assert.equal(firstRun.processedCount, 4);
  assert.equal(firstRun.insertedCount, 4);
  assert.deepEqual(source.fetchedPages, [1, 2]);
  assert.deepEqual(progress.loggedPages, [1, 2]);

  const resumable = await progress.createRun({
    source: "testsource",
    mode: "full",
    totalCount: 6,
    targetCount: 6,
    pageSize: 2,
  });
  progress.runs.set(resumable.id, { ...resumable, currentPage: 1, nextPage: 2, status: "failed" });
  source.fetchedPages.length = 0;

  const resumed = await runInitialSync({
    source,
    repository,
    progressStore: progress,
    createQuery: (page, pageSize) => ({ page, pageSize }),
    pageSize: 2,
    resumeRunId: resumable.id,
    requestDelayMs: 0,
  });

  assert.equal(resumed.status, "completed");
  assert.deepEqual(source.fetchedPages, [2, 3]);
});

class FakeSource {
  readonly source = "testsource";
  readonly fetchedPages: number[] = [];

  constructor(private readonly totalCount: number) {}

  async fetchPrograms(query: Query): Promise<SourcePageResult<Raw>> {
    this.fetchedPages.push(query.page);
    const start = (query.page - 1) * query.pageSize;
    const count = Math.min(query.pageSize, this.totalCount - start);
    const programs = Array.from({ length: count }, (_, index) => program(String(start + index + 1)));
    return {
      programs,
      rawRecords: programs.map((item) => ({
        sourceId: item.sourceId,
        rawPayload: { id: item.sourceId },
        fetchedAt: item.collectedAt,
      })),
      issues: [],
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalCount: this.totalCount,
        hasNextPage: start + count < this.totalCount,
      },
    };
  }
}

class FakeRepository implements GovernmentProgramRepository<Raw> {
  logs: SyncLogInput[] = [];

  async upsertProgram(value: NormalizedGovernmentProgram): Promise<ProgramUpsertResult> {
    return { action: "inserted", programId: value.sourceId, collectedAt: value.collectedAt };
  }

  async upsertPrograms(items: ProgramPersistenceItem<Raw>[]): Promise<ProgramBatchUpsertResult[]> {
    return items.map((item) => ({
      sourceId: item.program.sourceId,
      result: {
        action: "inserted",
        programId: item.program.sourceId,
        collectedAt: item.program.collectedAt,
      },
    }));
  }

  async writeSyncLog(input: SyncLogInput): Promise<void> {
    this.logs.push(input);
  }
}

class FakeProgressStore implements InitialSyncProgressStore {
  readonly runs = new Map<string, InitialSyncRun>();
  readonly loggedPages: number[] = [];
  private sequence = 0;

  async createRun(input: {
    source: string;
    mode: "sample" | "full";
    totalCount: number;
    targetCount: number;
    pageSize: number;
  }): Promise<InitialSyncRun> {
    const run: InitialSyncRun = {
      id: `run-${++this.sequence}`,
      source: input.source,
      mode: input.mode,
      totalCount: input.totalCount,
      targetCount: input.targetCount,
      pageSize: input.pageSize,
      currentPage: 0,
      nextPage: 1,
      processedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      failedCount: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: "running",
      lastError: null,
    };
    this.runs.set(run.id, run);
    return run;
  }

  async getRun(runId: string): Promise<InitialSyncRun | null> {
    return this.runs.get(runId) ?? null;
  }

  async recordPage(input: InitialSyncPageLog): Promise<InitialSyncRun> {
    this.loggedPages.push(input.pageNumber);
    const run = requireRun(this.runs.get(input.runId));
    const next = {
      ...run,
      currentPage: input.pageNumber,
      nextPage: input.result.status === "failed" ? input.pageNumber : input.pageNumber + 1,
      processedCount: run.processedCount + input.result.fetched_count,
      insertedCount: run.insertedCount + input.result.inserted_count,
      updatedCount: run.updatedCount + input.result.updated_count,
      unchangedCount: run.unchangedCount + input.result.unchanged_count,
      failedCount: run.failedCount + input.result.failed_count,
      status: "running" as const,
    };
    this.runs.set(run.id, next);
    return next;
  }

  async finishRun(runId: string, status: "completed" | "partial"): Promise<InitialSyncRun> {
    return this.finish(runId, status, null);
  }

  async failRun(runId: string, error: string): Promise<InitialSyncRun> {
    return this.finish(runId, "failed", error);
  }

  private finish(
    runId: string,
    status: "completed" | "partial" | "failed",
    lastError: string | null,
  ): InitialSyncRun {
    const run = requireRun(this.runs.get(runId));
    const finished = { ...run, status, lastError, finishedAt: new Date().toISOString() };
    this.runs.set(run.id, finished);
    return finished;
  }
}

function program(sourceId: string): NormalizedGovernmentProgram {
  const collectedAt = "2026-08-12T00:00:00.000Z";
  return {
    source: "testsource",
    sourceId,
    title: `공고 ${sourceId}`,
    category: null,
    ministry: null,
    agency: null,
    description: null,
    target: null,
    region: null,
    supportType: null,
    supportAmount: null,
    applicationMethod: null,
    contactInfo: null,
    startDate: null,
    endDate: null,
    publishedDate: null,
    sourceUpdatedDate: null,
    originalUrl: `https://example.test/${sourceId}`,
    applicationUrl: null,
    originalText: null,
    rawApplicationPeriod: null,
    keywords: [],
    isOngoing: false,
    collectedAt,
    lastCollectedAt: collectedAt,
  };
}

function requireRun(run: InitialSyncRun | undefined): InitialSyncRun {
  if (!run) throw new Error("run missing");
  return run;
}
