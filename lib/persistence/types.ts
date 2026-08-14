import type { NormalizedGovernmentProgram } from "../types/government-program.ts";

export type ProgramUpsertAction = "inserted" | "updated" | "unchanged";

export type ProgramUpsertResult = {
  action: ProgramUpsertAction;
  programId: string;
  collectedAt: string;
};

export type ProgramPersistenceItem<TRaw extends Record<string, unknown>> = {
  program: NormalizedGovernmentProgram;
  rawPayload: TRaw;
};

export type ProgramBatchUpsertResult = {
  sourceId: string;
  result?: ProgramUpsertResult;
  error?: string;
};

export type SyncLogInput = {
  source: string;
  startedAt: string;
  finishedAt: string;
  status: "success" | "partial" | "failed";
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  unchangedCount: number;
  errorMessage: string | null;
};

export interface GovernmentProgramRepository<TRaw extends Record<string, unknown>> {
  upsertProgram(
    program: NormalizedGovernmentProgram,
    rawPayload: TRaw,
  ): Promise<ProgramUpsertResult>;
  upsertPrograms?(
    items: ProgramPersistenceItem<TRaw>[],
  ): Promise<ProgramBatchUpsertResult[]>;
  writeSyncLog(input: SyncLogInput): Promise<void>;
}
