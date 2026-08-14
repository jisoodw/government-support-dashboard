import "server-only";

import type { Pool } from "pg";
import { createServerPostgresPool } from "../persistence/postgres-program-repository";
import { PROGRAM_CATEGORIES, type ProgramCategory } from "../classification/rules";

let pool: Pool | undefined;

export type ProgramStatus = "active" | "closing-soon" | "closed" | "all";
export type ProgramSort = "latest" | "deadline";

export type ProgramListQuery = {
  page: number;
  pageSize: 20 | 50;
  source?: "bizinfo" | "kstartup";
  search?: string;
  category?: ProgramCategory;
  status?: ProgramStatus;
  sort?: ProgramSort;
};

export type ProgramListItem = {
  id: string;
  source: string;
  sourceName: string;
  sourceId: string;
  title: string;
  categories: string[];
  agency: string | null;
  target: string | null;
  applicationPeriod: string | null;
  endDate: string | null;
  isOngoing: boolean;
  deadlineDays: number | null;
  originalUrl: string;
};

export type ProgramListPage = {
  items: ProgramListItem[];
  page: number;
  pageSize: 20 | 50;
  totalCount: number;
  totalPages: number;
};

export async function getProgramsPage(query: ProgramListQuery): Promise<ProgramListPage> {
  assertQuery(query);
  const database = getPool();
  const search = query.search?.trim() || null;
  const offset = (query.page - 1) * query.pageSize;
  const result = await database.query<{
    id: string;
    source: string;
    source_name: string;
    source_id: string;
    title: string;
    categories: string[];
    agency: string | null;
    target: string | null;
    application_period: string | null;
    end_date: string | null;
    is_ongoing: boolean;
    deadline_days: number | null;
    original_url: string;
    total_count: string;
  }>(`
    select
      gp.id,
      gp.source,
      coalesce(ds.display_name, gp.source) as source_name,
      gp.source_id,
      gp.title,
      coalesce(pc.categories, array['기타']::text[]) as categories,
      gp.agency,
      gp.target,
      coalesce(
        gp.raw_application_period,
        concat_ws(' ~ ',
          to_char(gp.start_date at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
          to_char(gp.end_date at time zone 'Asia/Seoul', 'YYYY-MM-DD')
        )
      ) as application_period,
      to_char(gp.end_date at time zone 'Asia/Seoul', 'YYYY-MM-DD') as end_date,
      gp.is_ongoing,
      case when gp.end_date is null then null else
        (gp.end_date at time zone 'Asia/Seoul')::date -
        (now() at time zone 'Asia/Seoul')::date
      end as deadline_days,
      gp.original_url,
      count(*) over ()::text as total_count
    from public.government_programs gp
    left join public.data_sources ds on ds.code = gp.source
    left join public.program_classifications pc on pc.program_id = gp.id
    where ($1::text is null or gp.source = $1)
      and ($2::text is null or concat_ws(' ',
        gp.title, gp.description, gp.agency, gp.target,
        array_to_string(gp.keywords, ' ')
      ) ilike '%' || $2 || '%')
      and ($3::text is null or $3 = any(coalesce(pc.categories, array['기타']::text[])))
      and (
        $4::text = 'all' or
        ($4 = 'active' and (
          gp.is_ongoing or (gp.end_date at time zone 'Asia/Seoul')::date >=
            (now() at time zone 'Asia/Seoul')::date
        )) or
        ($4 = 'closing-soon' and not gp.is_ongoing and
          (gp.end_date at time zone 'Asia/Seoul')::date between
            (now() at time zone 'Asia/Seoul')::date and
            (now() at time zone 'Asia/Seoul')::date + 7
        ) or
        ($4 = 'closed' and not gp.is_ongoing and gp.end_date is not null and
          (gp.end_date at time zone 'Asia/Seoul')::date <
            (now() at time zone 'Asia/Seoul')::date)
      )
    order by
      case when $5 = 'deadline' and not gp.is_ongoing and
        (gp.end_date at time zone 'Asia/Seoul')::date >=
          (now() at time zone 'Asia/Seoul')::date then gp.end_date end asc nulls last,
      case when $5 = 'deadline' and gp.is_ongoing then 0 else 1 end,
      gp.published_date desc nulls last,
      gp.start_date desc nulls last,
      gp.collected_at desc,
      gp.source,
      gp.source_id desc
    limit $6 offset $7
  `, [
    query.source ?? null,
    search,
    query.category ?? null,
    query.status ?? "all",
    query.sort ?? "latest",
    query.pageSize,
    offset,
  ]);

  const totalCount = Number(result.rows[0]?.total_count ?? 0);
  return {
    items: result.rows.map((row) => ({
      id: row.id,
      source: row.source,
      sourceName: row.source_name,
      sourceId: row.source_id,
      title: row.title,
      categories: row.categories,
      agency: row.agency,
      target: row.target,
      applicationPeriod: row.application_period || null,
      endDate: row.end_date,
      isOngoing: row.is_ongoing,
      deadlineDays: row.deadline_days,
      originalUrl: row.original_url,
    })),
    page: query.page,
    pageSize: query.pageSize,
    totalCount,
    totalPages: Math.ceil(totalCount / query.pageSize),
  };
}

function getPool(): Pool {
  pool ??= createServerPostgresPool();
  return pool;
}

function assertQuery(query: ProgramListQuery) {
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw new RangeError("page는 1 이상의 정수여야 합니다.");
  }
  if (query.pageSize !== 20 && query.pageSize !== 50) {
    throw new RangeError("pageSize는 20 또는 50이어야 합니다.");
  }
  if (query.search && query.search.length > 100) {
    throw new RangeError("검색어는 100자 이하여야 합니다.");
  }
  if (query.category && !PROGRAM_CATEGORIES.includes(query.category)) {
    throw new RangeError("지원하지 않는 카테고리입니다.");
  }
}
