import "server-only";

import type { GovernmentProgramRepository } from "../persistence/types";
import type { SourceQuery } from "../sources/types";
import { BizinfoAdapter, type BizinfoQuery, type BizinfoRawItem } from "../sources/bizinfo";
import { KstartupAdapter, type KstartupQuery, type KstartupRawItem } from "../sources/kstartup";
import {
  createServerPostgresPool,
  PostgresGovernmentProgramRepository,
} from "../persistence/postgres-program-repository";
import { retryOperation } from "./initial-sync";
import { syncSourcePage, type SyncResult, type SyncSource } from "./sync-source";

export type IncrementalSourceResult = Omit<SyncResult, "failures">;

export async function runMvpIncrementalSync(): Promise<{
  bizinfo: IncrementalSourceResult;
  kstartup: IncrementalSourceResult;
}> {
  const pool = createServerPostgresPool();
  try {
    const bizinfo = new BizinfoAdapter();
    const kstartup = new KstartupAdapter();
    const bizRepository = new PostgresGovernmentProgramRepository<BizinfoRawItem>(pool);
    const kRepository = new PostgresGovernmentProgramRepository<KstartupRawItem>(pool);

    const bizResult = await syncPages<BizinfoRawItem, BizinfoQuery>(
      bizinfo,
      bizRepository,
      (page) => ({ page, pageSize: 10 }),
      { maximumPages: 10, stopAfterUnchangedPages: 3 },
    );

    const currentResult = await syncPages<KstartupRawItem, KstartupQuery>(
      kstartup,
      kRepository,
      (page) => ({ page, pageSize: 20, recruiting: "Y" }),
      { maximumPages: Number.POSITIVE_INFINITY },
    );

    const today = seoulDate(new Date());
    const recentFrom = subtractDays(today, 31);
    const recentClosedResult = await syncPages<KstartupRawItem, KstartupQuery>(
      kstartup,
      kRepository,
      (page) => ({
        page,
        pageSize: 20,
        recruiting: "N",
        receptionStartFrom: compactDate(recentFrom),
        receptionEndTo: compactDate(today),
      }),
      { maximumPages: Number.POSITIVE_INFINITY },
    );

    return {
      bizinfo: publicResult(bizResult),
      kstartup: publicResult(mergeResults("kstartup", [currentResult, recentClosedResult])),
    };
  } finally {
    await pool.end();
  }
}

async function syncPages<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
>(
  source: SyncSource<TRaw, TQuery>,
  repository: GovernmentProgramRepository<TRaw>,
  createQuery: (page: number) => TQuery,
  policy: { maximumPages: number; stopAfterUnchangedPages?: number },
): Promise<SyncResult> {
  const results: SyncResult[] = [];
  let page = 1;
  let unchangedPages = 0;
  let totalPages = 1;

  do {
    const fetched = await retryOperation(
      () => source.fetchPrograms(createQuery(page)),
      { maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 4_000 },
    );
    totalPages = Math.ceil(
      fetched.value.pagination.totalCount / fetched.value.pagination.pageSize,
    );
    const result = await syncSourcePage(
      { source: source.source, async fetchPrograms() { return fetched.value; } },
      repository,
      createQuery(page),
    );
    results.push(result);
    unchangedPages = result.inserted_count === 0 && result.updated_count === 0 &&
      result.failed_count === 0 ? unchangedPages + 1 : 0;
    if (policy.stopAfterUnchangedPages && unchangedPages >= policy.stopAfterUnchangedPages) {
      break;
    }
    page += 1;
    if (page <= totalPages && page <= policy.maximumPages) await wait(350);
  } while (page <= totalPages && page <= policy.maximumPages);

  return mergeResults(source.source, results);
}

function mergeResults(source: string, results: SyncResult[]): SyncResult {
  const startedAt = results[0]?.started_at ?? new Date().toISOString();
  const finishedAt = results.at(-1)?.finished_at ?? startedAt;
  const total = (key: "fetched_count" | "inserted_count" | "updated_count" |
    "unchanged_count" | "failed_count") =>
    results.reduce((sum, result) => sum + result[key], 0);
  const failures = results.flatMap((result) => result.failures);
  return {
    source,
    fetched_count: total("fetched_count"),
    inserted_count: total("inserted_count"),
    updated_count: total("updated_count"),
    unchanged_count: total("unchanged_count"),
    failed_count: total("failed_count"),
    started_at: startedAt,
    finished_at: finishedAt,
    status: failures.length === 0 ? "success" :
      total("inserted_count") + total("updated_count") + total("unchanged_count") > 0
        ? "partial" : "failed",
    failures,
  };
}

function publicResult(result: SyncResult): IncrementalSourceResult {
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

function seoulDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

function subtractDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() - days);
  return result.toISOString().slice(0, 10);
}

function compactDate(date: string): string {
  return date.replaceAll("-", "");
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
