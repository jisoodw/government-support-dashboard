import "server-only";

import type { Pool } from "pg";
import { createServerPostgresPool } from "@/lib/persistence/postgres-program-repository";
import type {
  DashboardData,
  DashboardSource,
  RecentProgram,
} from "@/lib/dashboard/types";

let pool: Pool | undefined;

type MetricsRow = {
  as_of_date: string;
  total_programs: string;
  today_new_programs: string;
  today_closing_programs: string;
  closing_within_7_days_programs: string;
};

type ClassificationRow = {
  ai_ax_programs: string;
  rnd_programs: string;
};

type ProgramRow = {
  id: string;
  source: string;
  source_name: string;
  source_id: string;
  title: string;
  ministry: string | null;
  agency: string | null;
  target: string | null;
  region: string | null;
  category: string | null;
  raw_application_period: string | null;
  start_date: string | null;
  end_date: string | null;
  published_date: string | null;
  is_ongoing: boolean;
  deadline_days: number | null;
  original_url: string;
};

type SourceRow = {
  code: string;
  display_name: string;
  provider_name: string;
  program_count: string;
  last_sync_status: "success" | "partial" | "failed" | null;
  last_sync_at: Date | null;
};

export async function getDashboardData(): Promise<DashboardData> {
  const database = getPool();
  const [metricsResult, classificationResult, programsResult, sourcesResult] =
    await Promise.all([
      database.query<MetricsRow>(`
        select
          (now() at time zone 'Asia/Seoul')::date::text as as_of_date,
          metrics.total_programs::text,
          metrics.today_new_programs::text,
          metrics.today_closing_programs::text,
          metrics.closing_within_7_days_programs::text
        from public.get_dashboard_metrics() as metrics
      `),
      database.query<ClassificationRow>(`
        select
          count(*) filter (where pc.categories && array['AI', 'AX'])::text
            as ai_ax_programs,
          count(*) filter (where 'R&D' = any(pc.categories))::text
            as rnd_programs
        from public.program_classifications pc
      `),
      database.query<ProgramRow>(`
        with ranked_programs as (
          select
            gp.id,
            gp.source,
            coalesce(ds.display_name, gp.source) as source_name,
            gp.source_id,
            gp.title,
            gp.ministry,
            gp.agency,
            gp.target,
            gp.region,
            gp.category,
            gp.raw_application_period,
            to_char(gp.start_date at time zone 'Asia/Seoul', 'YYYY-MM-DD') as start_date,
            to_char(gp.end_date at time zone 'Asia/Seoul', 'YYYY-MM-DD') as end_date,
            gp.published_date::text,
            gp.is_ongoing,
            case
              when gp.end_date is null then null
              else (gp.end_date at time zone 'Asia/Seoul')::date
                - (now() at time zone 'Asia/Seoul')::date
            end as deadline_days,
            gp.original_url,
            row_number() over (
              partition by gp.source
              order by
                gp.published_date desc nulls last,
                gp.start_date desc nulls last,
                gp.collected_at desc,
                gp.source_id desc
            ) as source_rank,
            coalesce(
              gp.published_date::timestamp at time zone 'Asia/Seoul',
              gp.start_date,
              gp.collected_at
            ) as display_sort_at
          from public.government_programs gp
          left join public.data_sources ds on ds.code = gp.source
          where gp.is_ongoing
            or (
              gp.end_date is not null and
              (gp.end_date at time zone 'Asia/Seoul')::date >=
                (now() at time zone 'Asia/Seoul')::date
            )
        )
        select
          id, source, source_name, source_id, title, ministry, agency, target,
          region, category, raw_application_period, start_date, end_date,
          published_date, is_ongoing, deadline_days, original_url
        from ranked_programs
        where source_rank <= 4
        order by display_sort_at desc, source, source_id desc
        limit 8
      `),
      database.query<SourceRow>(`
        select
          ds.code,
          ds.display_name,
          ds.provider_name,
          (select count(*) from public.government_programs gp where gp.source = ds.code)::text
            as program_count,
          latest.status as last_sync_status,
          latest.finished_at as last_sync_at
        from public.data_sources ds
        left join lateral (
          select sl.status, sl.finished_at
          from public.sync_logs sl
          where sl.source = ds.code
          order by sl.started_at desc, sl.created_at desc
          limit 1
        ) latest on true
        where ds.code in ('bizinfo', 'kstartup')
        order by case ds.code when 'bizinfo' then 1 else 2 end
      `),
    ]);

  const metrics = requireRow(metricsResult.rows[0], "대시보드 집계 결과");
  const classifications = requireRow(
    classificationResult.rows[0],
    "분류 집계 결과",
  );

  return {
    asOfDateLabel: formatKoreanDate(metrics.as_of_date),
    metrics: {
      totalPrograms: Number(metrics.total_programs),
      todayNewPrograms: Number(metrics.today_new_programs),
      todayClosingPrograms: Number(metrics.today_closing_programs),
      closingWithin7DaysPrograms: Number(
        metrics.closing_within_7_days_programs,
      ),
      aiAxPrograms: Number(classifications.ai_ax_programs),
      rndPrograms: Number(classifications.rnd_programs),
    },
    recentPrograms: programsResult.rows.map(mapProgram),
    sources: sourcesResult.rows.map(mapSource),
  };
}

function getPool(): Pool {
  pool ??= createServerPostgresPool();
  return pool;
}

function mapProgram(row: ProgramRow): RecentProgram {
  const deadline = formatDeadline(row.deadline_days, row.is_ongoing);
  return {
    id: row.id,
    source: row.source,
    sourceName: row.source_name,
    sourceId: row.source_id,
    title: row.title,
    ministry: row.ministry,
    agency: row.agency,
    target: row.target,
    region: row.region,
    category: row.category,
    applicationPeriod:
      row.raw_application_period ?? formatPeriod(row.start_date, row.end_date),
    startDate: row.start_date,
    endDate: row.end_date,
    publishedDate: row.published_date,
    deadlineLabel: deadline.deadlineLabel,
    deadlineTone: deadline.deadlineTone,
    originalUrl: row.original_url,
  };
}

function mapSource(row: SourceRow): DashboardSource {
  const programCount = Number(row.program_count);
  return {
    code: row.code,
    name: row.display_name,
    owner: row.provider_name,
    programCount,
    connected:
      programCount > 0 &&
      (row.last_sync_status === "success" || row.last_sync_status === "partial"),
    lastSyncStatus: row.last_sync_status,
    lastSyncStatusLabel: formatSyncStatus(row.last_sync_status),
    lastSyncLabel: row.last_sync_at ? formatKoreanDateTime(row.last_sync_at) : null,
  };
}

function formatDeadline(
  days: number | null,
  isOngoing: boolean,
): Pick<RecentProgram, "deadlineLabel" | "deadlineTone"> {
  if (isOngoing) return { deadlineLabel: "상시접수", deadlineTone: "open" };
  if (days === null) return { deadlineLabel: "기간 확인", deadlineTone: "neutral" };
  if (days < 0) return { deadlineLabel: "마감", deadlineTone: "closed" };
  if (days === 0) return { deadlineLabel: "D-Day", deadlineTone: "urgent" };
  return {
    deadlineLabel: `D-${days}`,
    deadlineTone: days <= 7 ? "urgent" : "open",
  };
}

function formatPeriod(startDate: string | null, endDate: string | null): string | null {
  if (startDate && endDate) return `${formatDate(startDate)} ~ ${formatDate(endDate)}`;
  if (startDate) return `${formatDate(startDate)}부터`;
  if (endDate) return `${formatDate(endDate)}까지`;
  return null;
}

function formatDate(value: string): string {
  return value.replaceAll("-", ".");
}

function formatKoreanDate(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date(`${value}T12:00:00+09:00`));
}

function formatKoreanDateTime(value: Date): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

function formatSyncStatus(status: SourceRow["last_sync_status"]): string {
  if (status === "success") return "성공";
  if (status === "partial") return "일부 성공";
  if (status === "failed") return "실패";
  return "기록 없음";
}

function requireRow<T>(row: T | undefined, label: string): T {
  if (!row) throw new Error(`${label}가 없습니다.`);
  return row;
}
