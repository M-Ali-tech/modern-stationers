-- Modern Stationers – Supabase setup (run once in Supabase → SQL Editor → New query → Run)
-- One table holds every record (items, customers, sales, payments...) as JSON.
-- Later, on your own server, the same table works in any PostgreSQL.

create table if not exists public.records (
  tbl        text    not null,          -- items, customers, sales, receipts, moves, users, accounts, locations, settings
  id         text    not null,
  data       jsonb   not null,
  updated_at bigint  not null,          -- time of the save on the device (ms)
  deleted    boolean not null default false,
  srv        bigint  not null default 0, -- server time (microseconds), used to pull changes
  primary key (tbl, id)
);
create index if not exists records_srv_idx on public.records (srv);

create or replace function public.records_set_srv() returns trigger
language plpgsql as $$
begin
  new.srv := (extract(epoch from clock_timestamp()) * 1000000)::bigint;
  return new;
end $$;

drop trigger if exists records_set_srv on public.records;
create trigger records_set_srv before insert or update on public.records
for each row execute function public.records_set_srv();

-- Only signed-in accounts (your shop account) can read or write. Nobody else.
alter table public.records enable row level security;
drop policy if exists "shop read"   on public.records;
drop policy if exists "shop insert" on public.records;
drop policy if exists "shop update" on public.records;
create policy "shop read"   on public.records for select to authenticated using (true);
create policy "shop insert" on public.records for insert to authenticated with check (true);
create policy "shop update" on public.records for update to authenticated using (true) with check (true);
