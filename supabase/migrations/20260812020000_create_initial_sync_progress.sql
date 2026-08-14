begin;

create table public.initial_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null references public.data_sources(code)
    on update cascade on delete restrict,
  mode text not null,
  total_count integer not null,
  target_count integer not null,
  page_size integer not null,
  current_page integer not null default 0,
  next_page integer not null default 1,
  processed_count integer not null default 0,
  inserted_count integer not null default 0,
  updated_count integer not null default 0,
  unchanged_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'running',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now(),
  constraint initial_sync_runs_mode_check
    check (mode in ('sample', 'full')),
  constraint initial_sync_runs_status_check
    check (status in ('running', 'completed', 'partial', 'failed')),
  constraint initial_sync_runs_counts_check
    check (
      total_count >= 0 and target_count >= 0 and target_count <= total_count and
      page_size > 0 and current_page >= 0 and next_page >= 1 and
      processed_count >= 0 and inserted_count >= 0 and updated_count >= 0 and
      unchanged_count >= 0 and failed_count >= 0
    ),
  constraint initial_sync_runs_finished_check
    check (finished_at is null or finished_at >= started_at)
);

comment on table public.initial_sync_runs is
  '대량 Initial Sync의 source별 누적 진행률과 resume checkpoint';

create table public.initial_sync_pages (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.initial_sync_runs(id) on delete cascade,
  source text not null references public.data_sources(code)
    on update cascade on delete restrict,
  page_number integer not null,
  attempts integer not null default 1,
  fetched_count integer not null default 0,
  inserted_count integer not null default 0,
  updated_count integer not null default 0,
  unchanged_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  error_message text,
  created_at timestamptz not null default now(),
  db_updated_at timestamptz not null default now(),
  constraint initial_sync_pages_run_page_key unique (run_id, page_number),
  constraint initial_sync_pages_status_check
    check (status in ('success', 'partial', 'failed')),
  constraint initial_sync_pages_counts_check
    check (
      page_number >= 1 and attempts >= 1 and fetched_count >= 0 and
      inserted_count >= 0 and updated_count >= 0 and
      unchanged_count >= 0 and failed_count >= 0
    ),
  constraint initial_sync_pages_finished_check
    check (finished_at >= started_at)
);

comment on table public.initial_sync_pages is
  'Initial Sync page별 결과. 실패 page부터 재개할 수 있는 상세 checkpoint';

create index initial_sync_runs_source_started_at_idx
  on public.initial_sync_runs (source, started_at desc);
create index initial_sync_pages_run_page_idx
  on public.initial_sync_pages (run_id, page_number);

create trigger initial_sync_runs_set_db_updated_at
before update on public.initial_sync_runs
for each row execute function public.set_db_updated_at();

create trigger initial_sync_pages_set_db_updated_at
before update on public.initial_sync_pages
for each row execute function public.set_db_updated_at();

alter table public.initial_sync_runs enable row level security;
alter table public.initial_sync_pages enable row level security;

revoke all on public.initial_sync_runs from anon, authenticated;
revoke all on public.initial_sync_pages from anon, authenticated;
grant all on public.initial_sync_runs to service_role;
grant all on public.initial_sync_pages to service_role;

commit;
