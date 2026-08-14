begin;

-- 등록된 데이터 소스 목록입니다. 새 Adapter는 이 테이블에 코드만 추가하면 됩니다.
create table public.data_sources (
  code text primary key,
  display_name text not null,
  provider_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now(),
  constraint data_sources_code_format_check
    check (code ~ '^[a-z][a-z0-9_]*$')
);

comment on table public.data_sources is
  '기관별 Adapter를 등록하는 확장 가능한 데이터 소스 레지스트리';

insert into public.data_sources (code, display_name, provider_name)
values
  ('bizinfo', '기업마당', '중소벤처기업부'),
  ('kstartup', 'K-Startup', '창업진흥원');

-- 기관별 필드명을 공통 필드로 정규화한 지원사업 본문입니다.
-- 원본 JSON, 규칙 분류, AI 생성 데이터는 이 테이블에 섞지 않습니다.
create table public.government_programs (
  id uuid primary key default gen_random_uuid(),
  source text not null references public.data_sources(code)
    on update cascade on delete restrict,
  source_id text not null,
  title text not null,
  category text,
  ministry text,
  agency text,
  description text,
  target text,
  region text,
  support_type text,
  support_amount text,
  application_method text,
  contact_info text,
  start_date timestamptz,
  end_date timestamptz,
  published_date date,
  updated_date timestamptz,
  original_url text not null,
  application_url text,
  original_text text,
  raw_application_period text,
  keywords text[] not null default '{}'::text[],
  is_ongoing boolean not null default false,
  created_at timestamptz not null default now(),
  collected_at timestamptz not null default now(),
  last_collected_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now(),
  constraint government_programs_source_source_id_key
    unique (source, source_id),
  constraint government_programs_source_id_not_blank_check
    check (char_length(btrim(source_id)) > 0),
  constraint government_programs_title_not_blank_check
    check (char_length(btrim(title)) > 0),
  constraint government_programs_original_url_not_blank_check
    check (char_length(btrim(original_url)) > 0),
  constraint government_programs_collection_order_check
    check (last_collected_at >= collected_at)
);

comment on table public.government_programs is
  '모든 기관 Adapter가 공통으로 반환하는 정규화된 GovernmentProgram';
comment on column public.government_programs.published_date is
  '원본 정부기관이 공고를 등록한 날짜. 오늘 신규공고 집계 기준';
comment on column public.government_programs.updated_date is
  '원본 정부기관에서 제공한 최종 수정 시각';
comment on column public.government_programs.collected_at is
  '이 시스템이 공고를 최초로 수집한 시각. 재수집 시 변경되지 않음';
comment on column public.government_programs.last_collected_at is
  '이 시스템이 공고를 가장 최근에 확인한 시각';
comment on column public.government_programs.db_updated_at is
  '정규화된 DB 레코드가 마지막으로 변경된 시각';

-- 기관 API 응답 원문은 변경 없이 별도 보존합니다.
create table public.government_program_raw_payloads (
  program_id uuid primary key references public.government_programs(id)
    on delete cascade,
  raw_payload jsonb not null,
  payload_hash text,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now()
);

comment on table public.government_program_raw_payloads is
  '기관 API가 반환한 원본 JSON. 정규화 모델 및 생성 데이터와 분리';

-- AI가 아닌 규칙 기반 다중 카테고리 분류 결과입니다.
create table public.program_classifications (
  program_id uuid primary key references public.government_programs(id)
    on delete cascade,
  categories text[] not null default '{}'::text[],
  rule_version text not null,
  classified_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now(),
  constraint program_classifications_rule_version_not_blank_check
    check (char_length(btrim(rule_version)) > 0)
);

comment on table public.program_classifications is
  '제목·설명·키워드 규칙으로 생성한 다중 카테고리. 기관 원본 category와 분리';

-- Phase 2 이후 사용할 AI 생성 데이터 전용 테이블입니다.
create table public.program_ai_analyses (
  program_id uuid primary key references public.government_programs(id)
    on delete cascade,
  ai_summary text,
  ai_categories text[] not null default '{}'::text[],
  ai_keywords text[] not null default '{}'::text[],
  ai_score numeric(8, 3),
  ai_reason text,
  model_provider text,
  model_name text,
  ai_analyzed_at timestamptz,
  created_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now()
);

comment on table public.program_ai_analyses is
  '향후 LLM이 생성하는 분석 데이터. 원본 및 정규화 공고와 물리적으로 분리';

create table public.sync_logs (
  id uuid primary key default gen_random_uuid(),
  source text not null references public.data_sources(code)
    on update cascade on delete restrict,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running',
  fetched_count integer not null default 0,
  new_count integer not null default 0,
  updated_count integer not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  constraint sync_logs_status_check
    check (status in ('running', 'success', 'partial', 'failed')),
  constraint sync_logs_counts_nonnegative_check
    check (fetched_count >= 0 and new_count >= 0 and updated_count >= 0),
  constraint sync_logs_finished_after_started_check
    check (finished_at is null or finished_at >= started_at)
);

comment on table public.sync_logs is
  '데이터 소스별 수집 실행 결과. 한 소스의 실패가 다른 소스 로그에 영향을 주지 않음';

create index government_programs_published_date_idx
  on public.government_programs (published_date desc);
create index government_programs_end_date_idx
  on public.government_programs (end_date);
create index government_programs_source_idx
  on public.government_programs (source);
create index government_programs_ministry_idx
  on public.government_programs (ministry);
create index government_programs_agency_idx
  on public.government_programs (agency);
create index government_programs_keywords_gin_idx
  on public.government_programs using gin (keywords);
create index program_classifications_categories_gin_idx
  on public.program_classifications using gin (categories);
create index sync_logs_source_started_at_idx
  on public.sync_logs (source, started_at desc);

create function public.set_db_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.db_updated_at = now();
  return new;
end;
$$;

-- collected_at은 최초 수집 시각이므로 upsert/update로 덮어쓸 수 없습니다.
create function public.preserve_first_collected_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.collected_at = old.collected_at;
  return new;
end;
$$;

create trigger data_sources_set_db_updated_at
before update on public.data_sources
for each row execute function public.set_db_updated_at();

create trigger government_programs_preserve_first_collected_at
before update on public.government_programs
for each row execute function public.preserve_first_collected_at();

create trigger government_programs_set_db_updated_at
before update on public.government_programs
for each row execute function public.set_db_updated_at();

create trigger government_program_raw_payloads_set_db_updated_at
before update on public.government_program_raw_payloads
for each row execute function public.set_db_updated_at();

create trigger program_classifications_set_db_updated_at
before update on public.program_classifications
for each row execute function public.set_db_updated_at();

create trigger program_ai_analyses_set_db_updated_at
before update on public.program_ai_analyses
for each row execute function public.set_db_updated_at();

-- 기준일을 주입할 수 있어 자정이나 실행 시각에 영향받지 않고 테스트할 수 있습니다.
-- 기본 기준일은 명시적으로 Asia/Seoul의 오늘 날짜를 사용합니다.
create function public.get_dashboard_metrics(
  as_of_date date default (timezone('Asia/Seoul', statement_timestamp()))::date
)
returns table (
  total_programs bigint,
  active_programs bigint,
  today_new_programs bigint,
  today_closing_programs bigint,
  closing_within_7_days_programs bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*) as total_programs,
    count(*) filter (
      where gp.is_ongoing
        or gp.end_date is null
        or (gp.end_date at time zone 'Asia/Seoul')::date >= as_of_date
    ) as active_programs,
    count(*) filter (
      where gp.published_date = as_of_date
    ) as today_new_programs,
    count(*) filter (
      where not gp.is_ongoing
        and gp.end_date is not null
        and (gp.end_date at time zone 'Asia/Seoul')::date = as_of_date
    ) as today_closing_programs,
    count(*) filter (
      where not gp.is_ongoing
        and gp.end_date is not null
        and (gp.end_date at time zone 'Asia/Seoul')::date > as_of_date
        and (gp.end_date at time zone 'Asia/Seoul')::date <= as_of_date + 7
    ) as closing_within_7_days_programs
  from public.government_programs as gp;
$$;

comment on function public.get_dashboard_metrics(date) is
  'Asia/Seoul 기준 대시보드 날짜 집계. 신규는 published_date, 마감은 end_date 기준';

-- public 스키마의 모든 테이블은 RLS를 명시적으로 활성화합니다.
alter table public.data_sources enable row level security;
alter table public.government_programs enable row level security;
alter table public.government_program_raw_payloads enable row level security;
alter table public.program_classifications enable row level security;
alter table public.program_ai_analyses enable row level security;
alter table public.sync_logs enable row level security;

-- 공개 대시보드에 필요한 정규화 데이터만 읽을 수 있습니다.
create policy data_sources_public_read
  on public.data_sources for select
  to anon, authenticated
  using (true);

create policy government_programs_public_read
  on public.government_programs for select
  to anon, authenticated
  using (true);

create policy program_classifications_public_read
  on public.program_classifications for select
  to anon, authenticated
  using (true);

create policy program_ai_analyses_public_read
  on public.program_ai_analyses for select
  to anon, authenticated
  using (true);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.data_sources to anon, authenticated;
grant select on public.government_programs to anon, authenticated;
grant select on public.program_classifications to anon, authenticated;
grant select on public.program_ai_analyses to anon, authenticated;
grant execute on function public.get_dashboard_metrics(date) to anon, authenticated;

-- 쓰기, 원본 payload, 동기화 로그는 서버 전용 service_role에서만 접근합니다.
grant all on public.data_sources to service_role;
grant all on public.government_programs to service_role;
grant all on public.government_program_raw_payloads to service_role;
grant all on public.program_classifications to service_role;
grant all on public.program_ai_analyses to service_role;
grant all on public.sync_logs to service_role;
grant execute on function public.get_dashboard_metrics(date) to service_role;

commit;
