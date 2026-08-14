begin;

alter table public.sync_logs
  add column unchanged_count integer not null default 0
  constraint sync_logs_unchanged_count_nonnegative_check check (unchanged_count >= 0);

commit;
