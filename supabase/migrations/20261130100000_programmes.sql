-- Programmes group projects that belong together: several runs under one client contract, or the work around one product.
-- A programme has no budget of its own; its projects carry the dates, budget, price and margin.
create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  client_id uuid references public.clients,
  contract_url text not null default '',
  created_by uuid references public.people,
  created_at timestamptz not null default now()
);
alter table public.projects add column programme_id uuid references public.programmes on delete set null;
create index on public.projects (programme_id);
alter table public.programmes enable row level security;
revoke all on public.programmes from anon;
grant select, insert, update, delete on public.programmes to authenticated;
create policy programmes_read on public.programmes for select to authenticated using ((select private.is_member()));
create policy programmes_write on public.programmes for all to authenticated using ((select private.sees_all())) with check ((select private.sees_all()));
create trigger audit after insert or update or delete on public.programmes for each row execute function private.audit();
