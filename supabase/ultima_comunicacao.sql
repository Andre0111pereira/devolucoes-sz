-- =====================================================================
-- Última comunicação de cada ID (vem da base de monitoramento do Sitallcom)
-- A Torre de Controle (notebook) envia a cada atualização da base (~30 min).
-- O sistema grava a data na peça quando ela é bipada no recebimento.
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
create table if not exists public.comunicacao_equip (
  serial text primary key,
  data_gps timestamptz,
  data_sistema timestamptz,
  conta text,
  atualizado_em timestamptz not null default now()
);
alter table public.comunicacao_equip enable row level security;
grant select, insert, update on public.comunicacao_equip to authenticated;
drop policy if exists "leitura autenticados" on public.comunicacao_equip;
create policy "leitura autenticados" on public.comunicacao_equip for select to authenticated using (true);
drop policy if exists "comunicacao insert" on public.comunicacao_equip;
create policy "comunicacao insert" on public.comunicacao_equip for insert to authenticated with check (true);
drop policy if exists "comunicacao update" on public.comunicacao_equip;
create policy "comunicacao update" on public.comunicacao_equip for update to authenticated using (true) with check (true);
