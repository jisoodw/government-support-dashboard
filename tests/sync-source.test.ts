import assert from "node:assert/strict";
import test from "node:test";
import type { NormalizedGovernmentProgram } from "../lib/types/government-program.ts";
import type {
  GovernmentProgramRepository,
  ProgramUpsertResult,
  SyncLogInput,
} from "../lib/persistence/types.ts";
import { createStaticSourcePage, syncSourcePage } from "../lib/sync/sync-source.ts";

type Raw = Record<string, unknown>;

function program(sourceId: string): NormalizedGovernmentProgram {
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
    collectedAt: "2026-08-12T00:00:00.000Z",
    lastCollectedAt: "2026-08-12T00:00:00.000Z",
  };
}

class FakeRepository implements GovernmentProgramRepository<Raw> {
  logs: SyncLogInput[] = [];
  successfulIds: string[] = [];

  async upsertProgram(value: NormalizedGovernmentProgram): Promise<ProgramUpsertResult> {
    if (value.sourceId === "bad") throw new Error("의도된 저장 실패");
    this.successfulIds.push(value.sourceId);
    return {
      action:
        value.sourceId === "existing"
          ? "updated"
          : value.sourceId === "same"
            ? "unchanged"
            : "inserted",
      programId: value.sourceId,
      collectedAt: value.collectedAt,
    };
  }

  async writeSyncLog(input: SyncLogInput): Promise<void> {
    this.logs.push(input);
  }
}

test("공고 한 건의 저장 실패가 나머지 batch를 중단하지 않고 partial 로그를 남긴다", async () => {
  const programs = [program("new"), program("bad"), program("existing"), program("same")];
  const page = {
    programs,
    rawRecords: programs.map((value) => ({
      sourceId: value.sourceId,
      rawPayload: { pblancId: value.sourceId },
      fetchedAt: value.collectedAt,
    })),
    issues: [],
    pagination: { page: 1, pageSize: 4, totalCount: 4, hasNextPage: false },
  };
  const repository = new FakeRepository();

  const result = await syncSourcePage(
    createStaticSourcePage<Raw, { page: number; pageSize: number }>("testsource", page),
    repository,
    { page: 1, pageSize: 4 },
  );

  assert.deepEqual(repository.successfulIds, ["new", "existing", "same"]);
  assert.equal(result.fetched_count, 4);
  assert.equal(result.inserted_count, 1);
  assert.equal(result.updated_count, 1);
  assert.equal(result.unchanged_count, 1);
  assert.equal(result.failed_count, 1);
  assert.equal(result.status, "partial");
  assert.equal(repository.logs.length, 1);
  assert.equal(repository.logs[0].status, "partial");
});
