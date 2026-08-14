import "server-only";

import type { Pool } from "pg";
import type {
  InitialSyncPageLog,
  InitialSyncProgressStore,
  InitialSyncRun,
  InitialSyncRunStatus,
} from "../sync/initial-sync.ts";

type RunRow = {
  id: string;
  source: string;
  mode: "sample" | "full";
  total_count: number;
  target_count: number;
  page_size: number;
  current_page: number;
  next_page: number;
  processed_count: number;
  inserted_count: number;
  updated_count: number;
  unchanged_count: number;
  failed_count: number;
  started_at: Date;
  finished_at: Date | null;
  status: InitialSyncRunStatus;
  last_error: string | null;
};

export class PostgresInitialSyncProgressStore implements InitialSyncProgressStore {
  constructor(private readonly pool: Pool) {}

  async createRun(input: {
    source: string;
    mode: "sample" | "full";
    totalCount: number;
    targetCount: number;
    pageSize: number;
  }): Promise<InitialSyncRun> {
    const result = await this.pool.query<RunRow>(`
      insert into public.initial_sync_runs (
        source, mode, total_count, target_count, page_size
      ) values ($1, $2, $3, $4, $5)
      returning *
    `, [
      input.source,
      input.mode,
      input.totalCount,
      input.targetCount,
      input.pageSize,
    ]);
    return mapRun(requireRow(result.rows[0]));
  }

  async getRun(runId: string): Promise<InitialSyncRun | null> {
    const result = await this.pool.query<RunRow>(`
      select * from public.initial_sync_runs where id = $1
    `, [runId]);
    return result.rows[0] ? mapRun(result.rows[0]) : null;
  }

  async recordPage(input: InitialSyncPageLog): Promise<InitialSyncRun> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      await client.query(`
        insert into public.initial_sync_pages (
          run_id, source, page_number, attempts, fetched_count,
          inserted_count, updated_count, unchanged_count, failed_count,
          status, started_at, finished_at, error_message
        ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        on conflict (run_id, page_number) do update set
          attempts = excluded.attempts,
          fetched_count = excluded.fetched_count,
          inserted_count = excluded.inserted_count,
          updated_count = excluded.updated_count,
          unchanged_count = excluded.unchanged_count,
          failed_count = excluded.failed_count,
          status = excluded.status,
          started_at = excluded.started_at,
          finished_at = excluded.finished_at,
          error_message = excluded.error_message
      `, [
        input.runId,
        input.source,
        input.pageNumber,
        input.attempts,
        input.result.fetched_count,
        input.result.inserted_count,
        input.result.updated_count,
        input.result.unchanged_count,
        input.result.failed_count,
        input.result.status,
        input.result.started_at,
        input.result.finished_at,
        input.result.failures.length
          ? JSON.stringify(input.result.failures.slice(0, 20))
          : null,
      ]);

      const result = await client.query<RunRow>(`
        update public.initial_sync_runs run
        set
          current_page = $2,
          next_page = case when $3 = 'failed' then $2 else $2 + 1 end,
          processed_count = totals.processed_count,
          inserted_count = totals.inserted_count,
          updated_count = totals.updated_count,
          unchanged_count = totals.unchanged_count,
          failed_count = totals.failed_count,
          status = 'running',
          finished_at = null,
          last_error = $4
        from (
          select
            coalesce(sum(fetched_count), 0)::integer as processed_count,
            coalesce(sum(inserted_count), 0)::integer as inserted_count,
            coalesce(sum(updated_count), 0)::integer as updated_count,
            coalesce(sum(unchanged_count), 0)::integer as unchanged_count,
            coalesce(sum(failed_count), 0)::integer as failed_count
          from public.initial_sync_pages
          where run_id = $1
        ) totals
        where run.id = $1
        returning run.*
      `, [
        input.runId,
        input.pageNumber,
        input.result.status,
        input.result.failures[0]?.message ?? null,
      ]);
      await client.query("commit");
      return mapRun(requireRow(result.rows[0]));
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  async finishRun(
    runId: string,
    status: "completed" | "partial",
  ): Promise<InitialSyncRun> {
    return this.setTerminalStatus(runId, status, null);
  }

  async failRun(runId: string, error: string): Promise<InitialSyncRun> {
    return this.setTerminalStatus(runId, "failed", error);
  }

  private async setTerminalStatus(
    runId: string,
    status: "completed" | "partial" | "failed",
    error: string | null,
  ): Promise<InitialSyncRun> {
    const result = await this.pool.query<RunRow>(`
      update public.initial_sync_runs
      set status = $2, finished_at = now(), last_error = $3
      where id = $1
      returning *
    `, [runId, status, error]);
    return mapRun(requireRow(result.rows[0]));
  }
}

function mapRun(row: RunRow): InitialSyncRun {
  return {
    id: row.id,
    source: row.source,
    mode: row.mode,
    totalCount: row.total_count,
    targetCount: row.target_count,
    pageSize: row.page_size,
    currentPage: row.current_page,
    nextPage: row.next_page,
    processedCount: row.processed_count,
    insertedCount: row.inserted_count,
    updatedCount: row.updated_count,
    unchangedCount: row.unchanged_count,
    failedCount: row.failed_count,
    startedAt: row.started_at.toISOString(),
    finishedAt: row.finished_at?.toISOString() ?? null,
    status: row.status,
    lastError: row.last_error,
  };
}

function requireRow<T>(row: T | undefined): T {
  if (!row) throw new Error("Initial Sync 진행률 DB 결과가 없습니다.");
  return row;
}
