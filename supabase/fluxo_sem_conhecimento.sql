-- =====================================================================
-- Decisão do Suporte para peças sem conhecimento + retorno de assistência na bipagem
-- Rode este arquivo uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
-- Novo status: o Suporte definiu devolver/descartar/outro e o laboratório ainda não confirmou.
alter table public.sem_conhecimento drop constraint if exists sem_conhecimento_status_check;
alter table public.sem_conhecimento add constraint sem_conhecimento_status_check
  check (status in ('Aberto','Aguardando laboratório','Resolvido'));
alter table public.sem_conhecimento add column if not exists acao text;
alter table public.sem_conhecimento add column if not exists pedido_id uuid;
alter table public.sem_conhecimento add column if not exists pedido_numero text;
alter table public.sem_conhecimento add column if not exists lab_ciente_em timestamptz;
alter table public.sem_conhecimento add column if not exists lab_ciente_por_nome text;

-- Pedido aberto automaticamente quando o laboratório bipa um ID com pendência de retorno de assistência.
alter table public.pedidos add column if not exists origem text;
drop policy if exists "pedidos insert retorno assistencia" on public.pedidos;
create policy "pedidos insert retorno assistencia" on public.pedidos for insert to authenticated
  with check (meu_perfil() = 'laboratorio' and origem = 'Retorno de assistência');
