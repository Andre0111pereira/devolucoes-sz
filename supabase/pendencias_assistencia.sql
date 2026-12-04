-- =====================================================================
-- Pendências de devolução das assistências (pedidos AS da planilha de Pedidos)
-- Rode este arquivo uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- Cada linha é um ID que foi trocado em assistência e ainda não voltou do cliente.
-- Quando o Laboratório bipa o ID, o sistema avisa e marca a pendência como devolvida.
-- =====================================================================
create table if not exists public.pendencias_assist (
  id uuid primary key default gen_random_uuid(),
  serial text not null unique,
  pedido_as text,                    -- ex.: 2539-17122025-AS2 (vários separados por " / ")
  cliente text,
  situacao text,                     -- Ativo na conta do cliente / Desativado na conta do cliente
  conta_atual text,                  -- conta onde o ID está no Sitallcom
  data_pedido date,
  comercial text,
  importado_em timestamptz default now(),
  devolvido_em timestamptz,          -- preenchido ao bipar
  devolvido_por_nome text,
  devolvido_ref text                 -- pedido de devolução / recebimento em que foi bipado
);
-- Já voltou antes do sistema (cruzamento com o Sitallcom): 'Em posse da Santos & Zanon' ou 'Realocado para outro cliente'.
-- Vazio = pendência em aberto (faltando voltar).
alter table public.pendencias_assist add column if not exists retorno text;

alter table public.pendencias_assist enable row level security;

drop policy if exists "leitura autenticados" on public.pendencias_assist;
create policy "leitura autenticados" on public.pendencias_assist for select to authenticated using (true);
-- Gestão importa e apaga a lista; qualquer perfil marca a devolução ao bipar.
drop policy if exists "pendencias gestao" on public.pendencias_assist;
create policy "pendencias gestao" on public.pendencias_assist for all to authenticated
  using (meu_perfil() = 'gestao') with check (meu_perfil() = 'gestao');
drop policy if exists "pendencias baixa" on public.pendencias_assist;
create policy "pendencias baixa" on public.pendencias_assist for update to authenticated using (true) with check (true);

grant select, insert, update, delete on public.pendencias_assist to authenticated;
