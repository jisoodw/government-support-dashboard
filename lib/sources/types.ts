import type { NormalizedGovernmentProgram } from "../types/government-program.ts";

export type SourceQuery = {
  page: number;
  pageSize: number;
};

export type SourceRawRecord<TRaw extends Record<string, unknown>> = {
  sourceId: string;
  rawPayload: TRaw;
  fetchedAt: string;
};

export type SourceItemIssue = {
  index: number;
  sourceId: string | null;
  code: "MISSING_SOURCE_ID" | "MISSING_TITLE" | "MISSING_ORIGINAL_URL";
  message: string;
};

export type SourcePageResult<TRaw extends Record<string, unknown>> = {
  programs: NormalizedGovernmentProgram[];
  rawRecords: SourceRawRecord<TRaw>[];
  issues: SourceItemIssue[];
  pagination: {
    page: number;
    pageSize: number;
    totalCount: number;
    hasNextPage: boolean;
  };
};

export interface GovernmentProgramSourceAdapter<
  TRaw extends Record<string, unknown>,
  TQuery extends SourceQuery,
> {
  readonly source: string;
  fetch(query: TQuery): Promise<unknown>;
  validate(payload: unknown): {
    items: TRaw[];
    page: number;
    pageSize: number;
    totalCount: number;
  };
  normalize(item: TRaw, collectedAt: string): NormalizedGovernmentProgram;
  fetchPrograms(query: TQuery): Promise<SourcePageResult<TRaw>>;
}
