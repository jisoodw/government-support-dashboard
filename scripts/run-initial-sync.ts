import { requireServerEnv } from "./env.ts";
import { BizinfoAdapter, type BizinfoQuery, type BizinfoRawItem } from "../lib/sources/bizinfo.ts";
import { KstartupAdapter, type KstartupQuery, type KstartupRawItem } from "../lib/sources/kstartup.ts";
import {
  createServerPostgresPool,
  PostgresGovernmentProgramRepository,
} from "../lib/persistence/postgres-program-repository.ts";
import { PostgresInitialSyncProgressStore } from "../lib/persistence/postgres-initial-sync-progress.ts";
import { runInitialSync, type InitialSyncRun } from "../lib/sync/initial-sync.ts";
import type { SourceQuery } from "../lib/sources/types.ts";
import type { SyncSource } from "../lib/sync/sync-source.ts";

const args = parseArgs(process.argv.slice(2));
if (args.full && process.env.ALLOW_FULL_INITIAL_SYNC !== "true") {
  throw new Error(
    "전체 Initial Sync는 사용자 승인 후 ALLOW_FULL_INITIAL_SYNC=true를 명시해야 실행할 수 있습니다.",
  );
}

const connectionString = requireServerEnv("SUPABASE_DATABASE_URL");
const pool = createServerPostgresPool(connectionString);
const progressStore = new PostgresInitialSyncProgressStore(pool);

try {
  let result: InitialSyncRun;
  if (args.source === "bizinfo") {
    result = await execute<BizinfoRawItem, BizinfoQuery>(
      new BizinfoAdapter(),
      new PostgresGovernmentProgramRepository<BizinfoRawItem>(pool),
      10,
    );
  } else {
    result = await execute<KstartupRawItem, KstartupQuery>(
      new KstartupAdapter(),
      new PostgresGovernmentProgramRepository<KstartupRawItem>(pool),
      20,
      createKstartupQuery(args.kstartupScope),
    );
  }

  console.log(JSON.stringify({ event: "initial_sync_finished", ...result }, null, 2));
  if (result.status === "failed") process.exitCode = 1;
} finally {
  await pool.end();
}

async function execute<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
>(
  source: SyncSource<TRaw, TQuery>,
  repository: PostgresGovernmentProgramRepository<TRaw>,
  pageSize: number,
  createQuery: (page: number, size: number) => TQuery = (page, size) =>
    ({ page, pageSize: size }) as TQuery,
): Promise<InitialSyncRun> {
  return runInitialSync({
    source,
    repository,
    progressStore,
    createQuery,
    pageSize,
    maxRecords: args.full ? undefined : args.limit,
    resumeRunId: args.resumeRunId,
    requestDelayMs: 400,
    retryPolicy: { maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 4_000 },
    onProgress(run, page) {
      console.log(JSON.stringify({
        event: "initial_sync_progress",
        run_id: run.id,
        source: run.source,
        total_count: run.totalCount,
        target_count: run.targetCount,
        processed_count: run.processedCount,
        inserted_count: run.insertedCount,
        updated_count: run.updatedCount,
        unchanged_count: run.unchangedCount,
        failed_count: run.failedCount,
        current_page: run.currentPage,
        next_page: run.nextPage,
        page_status: page.status,
      }));
    },
  });
}

function parseArgs(values: string[]): {
  source: "bizinfo" | "kstartup";
  limit?: number;
  full: boolean;
  resumeRunId?: string;
  kstartupScope: "current" | "recent-closed";
} {
  const value = (name: string) => {
    const index = values.indexOf(name);
    return index >= 0 ? values[index + 1] : undefined;
  };
  const source = value("--source");
  if (source !== "bizinfo" && source !== "kstartup") {
    throw new Error("--source는 bizinfo 또는 kstartup이어야 합니다.");
  }
  const full = values.includes("--full");
  const rawLimit = value("--limit");
  const limit = rawLimit ? Number(rawLimit) : undefined;
  if (!full && (!Number.isInteger(limit) || (limit ?? 0) < 1)) {
    throw new Error("샘플 실행에는 --limit 양의 정수가 필요합니다.");
  }
  if (full && rawLimit) {
    throw new Error("--full과 --limit은 함께 사용할 수 없습니다.");
  }
  const kstartupScope = value("--kstartup-scope") ?? "current";
  if (kstartupScope !== "current" && kstartupScope !== "recent-closed") {
    throw new Error("--kstartup-scope는 current 또는 recent-closed여야 합니다.");
  }
  return {
    source,
    full,
    limit,
    resumeRunId: value("--resume"),
    kstartupScope,
  };
}

function createKstartupQuery(
  scope: "current" | "recent-closed",
): (page: number, pageSize: number) => KstartupQuery {
  const today = seoulDate(new Date());
  const cutoff = subtractOneYear(today);

  if (scope === "current") {
    return (page, pageSize) => ({ page, pageSize, recruiting: "Y" });
  }

  return (page, pageSize) => ({
    page,
    pageSize,
    recruiting: "N",
    receptionStartFrom: compactDate(cutoff),
    receptionEndTo: compactDate(today),
  });
}

function seoulDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function subtractOneYear(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(Date.UTC(year - 1, month - 1, day));
  return result.toISOString().slice(0, 10);
}

function compactDate(date: string): string {
  return date.replaceAll("-", "");
}
