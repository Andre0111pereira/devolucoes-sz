-- =====================================================================
-- Sistema de Devolução e Assistência – Santos e Zanon
-- Rode este arquivo inteiro no SQL Editor do Supabase (uma vez).
-- =====================================================================

-- ---------- Perfis de usuário ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  email text,
  perfil text not null default 'suporte' check (perfil in ('suporte','laboratorio','gestao')),
  criado_em timestamptz not null default now()
);

-- Cria o perfil automaticamente quando um usuário é cadastrado no Auth.
-- O perfil padrão é "suporte"; a Gestão altera na tabela profiles.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nome, email, perfil)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1)),
          new.email,
          coalesce(new.raw_user_meta_data->>'perfil','suporte'))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Clientes (garantia por contrato) ----------
create table if not exists public.clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  garantia_dias int,                 -- nulo = usa o padrão da configuração
  sem_nf boolean not null default false, -- cliente que normalmente não envia NF
  sem_ids boolean not null default false, -- cliente que normalmente não informa os IDs
  criado_em timestamptz not null default now()
);

-- ---------- Pedidos ----------
create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,       -- DEV-2026-0001 / AST-2026-0001
  tipo text not null check (tipo in ('DEV','AST')),
  ano int not null,
  seq int not null,
  cliente text not null,
  retornavel boolean not null default true,
  status text not null default 'Pendente de chegada'
    check (status in ('Pendente de chegada','Recebido parcial','Recebido','Em análise','Análise concluída','Aguardando destinação','Finalizado')),
  qtd_esperada int not null default 0,
  qtd_recebida int not null default 0,
  observacao text,
  problema_reportado text,          -- relato do cliente para o pedido
  contato_nome text,                -- quem ligou
  contato_telefone text,
  contato_email text,
  chamado text,                     -- nº do chamado / protocolo
  envio_forma text,                 -- Coleta, Correios, Transportadora, Motoboy...
  envio_rastreio text,
  nf_situacao text not null default 'NF pendente' check (nf_situacao in ('NF pendente','Com NF','Sem NF')),
  nf_numero text,
  local_instalacao text,            -- placa do veículo ou local
  parou_em date,
  anexos jsonb not null default '[]'::jsonb,
  lote_sc_id uuid,                  -- pedido gerado a partir de um recebimento sem pedido
  processo_externo text,
  ids_na_chegada boolean not null default false, -- cliente não informou os IDs; laboratório identifica ao receber
  qtd_estimada int,
  recebimento_fechado boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por uuid references auth.users(id),
  criado_por_nome text,
  recebido_em timestamptz,           -- primeira peça bipada
  recebido_total_em timestamptz,     -- última peça esperada bipada
  analise_inicio_em timestamptz,
  concluido_em timestamptz,
  analista_nome text,
  laudo_path text,
  laudo_formato int,                 -- versão do layout do laudo guardado
  unique (tipo, ano, seq)
);

-- Numeração automática: sequência por tipo, reinicia a cada ano.
create table if not exists public.numeracao (
  tipo text not null,
  ano int not null,
  ultimo int not null default 0,
  primary key (tipo, ano)
);

create or replace function public.proximo_numero(p_tipo text) returns json
language plpgsql security definer set search_path = public as $$
declare v_ano int := extract(year from (now() at time zone 'America/Sao_Paulo'))::int;
        v_seq int;
begin
  insert into numeracao(tipo, ano, ultimo) values (p_tipo, v_ano, 1)
  on conflict (tipo, ano) do update set ultimo = numeracao.ultimo + 1
  returning ultimo into v_seq;
  return json_build_object('ano', v_ano, 'seq', v_seq,
         'numero', p_tipo || '-' || v_ano || '-' || lpad(v_seq::text, 4, '0'));
end $$;

-- ---------- Lotes de envio à Suntech ----------
create table if not exists public.lotes_suntech (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  status text not null default 'Montando' check (status in ('Montando','Enviado','Retornado')),
  criado_em timestamptz not null default now(),
  enviado_em timestamptz,
  retornado_em timestamptz,
  criado_por_nome text
);

-- ---------- Recebimento sem pedido (lote "sem conhecimento") ----------
-- Caixa que chegou sem pedido aberto. O laboratório bipa tudo; o Suporte decide o destino.
create table if not exists public.lotes_sc (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,          -- SC-2026-0001
  ano int, seq int,
  cliente text,                         -- pode ser desconhecido no início
  processo_externo text,                -- nº do processo em outro sistema (ex.: Zoho)
  recebimento_via text,                 -- Motorista, Correios, Transportadora...
  data_chegada date,
  observacao text,
  status text not null default 'Recebendo'
    check (status in ('Recebendo','Aguardando Suporte','Convertido em pedido','Encerrado','Cancelado')),
  qtd int,
  totais jsonb,                         -- quantidade por modelo ao concluir
  pedido_id uuid references public.pedidos(id),
  pedido_numero text,
  destino text,                         -- quando encerrado sem virar pedido
  criado_em timestamptz not null default now(),
  criado_por_nome text,
  concluido_em timestamptz,
  resolvido_em timestamptz,
  resolvido_por_nome text
);

-- ---------- Peças ----------
create table if not exists public.pecas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid references public.pedidos(id) on delete cascade,
  lote_sc_id uuid references public.lotes_sc(id), -- peça recebida sem pedido (antes de virar pedido)
  serial text not null,
  modelo text not null,
  status text not null default 'Esperada'
    check (status in ('Esperada','Recebida','Boa','Ruim')),
  recebido_em timestamptz,
  recebido_por_nome text,
  garantia text,                     -- Dentro / Fora / Sem data de saída
  problema_reportado text,           -- o que o cliente relatou
  problema text,                     -- problema identificado pelo laboratório
  foto_path text,
  destinacao text,
  deposito text check (deposito in ('AN-MATRIZ','ALMOX-MATRIZ','SUNT-MANUT')),
  analisado_em timestamptz,
  analisado_por_nome text,
  lote_id uuid references public.lotes_suntech(id),
  ultima_comunicacao timestamptz,   -- última comunicação do equipamento (vai no laudo)
  parecer text,                      -- observação técnica da análise (vai no laudo)
  suntech_resultado text check (suntech_resultado in ('Consertada','Sem conserto/descarte')),
  criado_em timestamptz not null default now()
);
-- Para bancos criados antes destes campos:
alter table public.pedidos add column if not exists problema_reportado text;
alter table public.pecas add column if not exists problema_reportado text;
alter table public.pedidos add column if not exists laudo_formato int;
alter table public.pedidos add column if not exists contato_nome text;
alter table public.pedidos add column if not exists contato_telefone text;
alter table public.pedidos add column if not exists contato_email text;
alter table public.pedidos add column if not exists chamado text;
alter table public.pedidos add column if not exists envio_forma text;
alter table public.pedidos add column if not exists envio_rastreio text;
alter table public.pedidos add column if not exists nf_situacao text not null default 'NF pendente';
alter table public.pedidos add column if not exists nf_numero text;
alter table public.pedidos add column if not exists local_instalacao text;
alter table public.pedidos add column if not exists parou_em date;
alter table public.pedidos add column if not exists anexos jsonb not null default '[]'::jsonb;
alter table public.clientes add column if not exists sem_nf boolean not null default false;
alter table public.clientes add column if not exists sem_ids boolean not null default false;
alter table public.pedidos add column if not exists ids_na_chegada boolean not null default false;
alter table public.pedidos add column if not exists qtd_estimada int;
alter table public.pedidos add column if not exists recebimento_fechado boolean not null default false;
alter table public.pedidos add column if not exists lote_sc_id uuid;
alter table public.pedidos add column if not exists processo_externo text;
alter table public.pecas add column if not exists lote_sc_id uuid references public.lotes_sc(id);
alter table public.pecas add column if not exists ultima_comunicacao timestamptz;
alter table public.pecas add column if not exists parecer text;
-- Depois da análise: tratativa do Suporte com o cliente e destinação final pelo laboratório
alter table public.pedidos drop constraint if exists pedidos_status_check;
alter table public.pedidos add constraint pedidos_status_check
  check (status in ('Pendente de chegada','Recebido parcial','Recebido','Em análise','Análise concluída','Aguardando destinação','Finalizado'));
alter table public.pedidos add column if not exists tratativa_em timestamptz;
alter table public.pedidos add column if not exists tratativa_por_nome text;
alter table public.pedidos add column if not exists tratativa_obs text;
alter table public.pedidos add column if not exists finalizado_em timestamptz;
alter table public.pedidos add column if not exists finalizado_por_nome text;
alter table public.pecas add column if not exists fotos jsonb not null default '[]'::jsonb;  -- várias fotos da peça
alter table public.pecas add column if not exists tratativa text;          -- decisão do Suporte com o cliente
alter table public.pecas add column if not exists destino_final text;      -- estoque, devolver ao cliente, descarte, Suntech
alter table public.pecas add column if not exists destino_em timestamptz;
alter table public.pecas add column if not exists destino_por_nome text;

create index if not exists pecas_serial_idx on public.pecas(serial);
create index if not exists pecas_pedido_idx on public.pecas(pedido_id);

-- ---------- Peças sem conhecimento ----------
create table if not exists public.sem_conhecimento (
  id uuid primary key default gen_random_uuid(),
  serial text not null,
  modelo text,
  status text not null default 'Aberto' check (status in ('Aberto','Resolvido')),
  bipado_em timestamptz not null default now(),
  bipado_por_nome text,
  cliente text,
  destino text,
  resolvido_em timestamptz,
  resolvido_por_nome text
);

-- ---------- Data de saída das peças (para garantia) ----------
-- Importada do Sitallcom / planilha de pedidos pela tela de Configurações.
create table if not exists public.saidas (
  serial text primary key,
  data_saida date not null,
  cliente text,
  origem text
);

-- ---------- Configurações ----------
create table if not exists public.config (
  chave text primary key,
  valor text not null
);
insert into public.config(chave, valor) values
  ('dias_alerta_parado','7'),
  ('garantia_padrao_dias','90'),
  ('email_suporte',''),
  ('analista_laudo','')
on conflict (chave) do nothing;

-- ---------- Auditoria ----------
create table if not exists public.auditoria (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  usuario_id uuid default auth.uid(),
  usuario_nome text,
  acao text not null,
  entidade text,
  entidade_id text,
  detalhe jsonb
);
create index if not exists auditoria_em_idx on public.auditoria(em desc);

-- =====================================================================
-- Segurança (RLS)
-- Todos os usuários autenticados leem tudo. Cada perfil grava o que lhe cabe.
-- =====================================================================
create or replace function public.meu_perfil() returns text
language sql stable security definer set search_path = public as $$
  select perfil from profiles where id = auth.uid()
$$;

alter table public.profiles enable row level security;
alter table public.clientes enable row level security;
alter table public.pedidos enable row level security;
alter table public.numeracao enable row level security;
alter table public.lotes_suntech enable row level security;
alter table public.lotes_sc enable row level security;
alter table public.pecas enable row level security;
alter table public.sem_conhecimento enable row level security;
alter table public.saidas enable row level security;
alter table public.config enable row level security;
alter table public.auditoria enable row level security;

do $$
declare t text;
begin
  foreach t in array array['profiles','clientes','pedidos','lotes_suntech','lotes_sc','pecas','sem_conhecimento','saidas','config','auditoria']
  loop
    execute format('drop policy if exists "leitura autenticados" on public.%I', t);
    execute format('create policy "leitura autenticados" on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Pedidos: Suporte e Gestão criam; todos os perfis atualizam (o laboratório muda o status).
drop policy if exists "pedidos insert" on public.pedidos;
create policy "pedidos insert" on public.pedidos for insert to authenticated
  with check (meu_perfil() in ('suporte','gestao'));
drop policy if exists "pedidos update" on public.pedidos;
create policy "pedidos update" on public.pedidos for update to authenticated using (true);

-- Peças: todos os perfis gravam (suporte cria ao abrir, laboratório bipa e analisa).
drop policy if exists "pecas insert" on public.pecas;
create policy "pecas insert" on public.pecas for insert to authenticated with check (true);
drop policy if exists "pecas delete" on public.pecas;
create policy "pecas delete" on public.pecas for delete to authenticated using (true);
drop policy if exists "pecas update" on public.pecas;
create policy "pecas update" on public.pecas for update to authenticated using (true);

drop policy if exists "sc insert" on public.sem_conhecimento;
create policy "sc insert" on public.sem_conhecimento for insert to authenticated with check (true);
drop policy if exists "sc update" on public.sem_conhecimento;
create policy "sc update" on public.sem_conhecimento for update to authenticated using (true);

drop policy if exists "lotes_sc write" on public.lotes_sc;
create policy "lotes_sc write" on public.lotes_sc for all to authenticated using (true) with check (true);

drop policy if exists "lotes write" on public.lotes_suntech;
create policy "lotes write" on public.lotes_suntech for all to authenticated
  using (meu_perfil() in ('laboratorio','gestao')) with check (meu_perfil() in ('laboratorio','gestao'));

drop policy if exists "clientes write" on public.clientes;
create policy "clientes write" on public.clientes for all to authenticated using (true) with check (true);

drop policy if exists "saidas write" on public.saidas;
create policy "saidas write" on public.saidas for all to authenticated
  using (meu_perfil() = 'gestao') with check (meu_perfil() = 'gestao');

drop policy if exists "config write" on public.config;
create policy "config write" on public.config for all to authenticated
  using (meu_perfil() = 'gestao') with check (meu_perfil() = 'gestao');

drop policy if exists "profiles gestao" on public.profiles;
create policy "profiles gestao" on public.profiles for update to authenticated
  using (meu_perfil() = 'gestao');

-- Auditoria: só inserção (ninguém edita ou apaga).
drop policy if exists "auditoria insert" on public.auditoria;
create policy "auditoria insert" on public.auditoria for insert to authenticated with check (true);

-- Auditoria automática no banco: toda alteração em pedidos e peças fica registrada,
-- mesmo que feita fora do sistema.
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into auditoria(usuario_id, usuario_nome, acao, entidade, entidade_id, detalhe)
  values (auth.uid(),
          (select nome from profiles where id = auth.uid()),
          'db:' || lower(tg_op), tg_table_name,
          case when tg_op = 'DELETE' then old.id::text else new.id::text end,
          case when tg_op = 'UPDATE' then jsonb_build_object('antes', to_jsonb(old), 'depois', to_jsonb(new))
               when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return null;
end $$;

drop trigger if exists audit_pedidos on public.pedidos;
create trigger audit_pedidos after insert or update or delete on public.pedidos
  for each row execute function public.audit_trigger();
drop trigger if exists audit_pecas on public.pecas;
create trigger audit_pecas after insert or update or delete on public.pecas
  for each row execute function public.audit_trigger();

-- =====================================================================
-- Tempo real
-- =====================================================================
do $$
begin
  begin alter publication supabase_realtime add table public.pedidos; exception when others then null; end;
  begin alter publication supabase_realtime add table public.pecas; exception when others then null; end;
  begin alter publication supabase_realtime add table public.sem_conhecimento; exception when others then null; end;
  begin alter publication supabase_realtime add table public.lotes_suntech; exception when others then null; end;
  begin alter publication supabase_realtime add table public.lotes_sc; exception when others then null; end;
end $$;

-- =====================================================================
-- Armazenamento: fotos das peças e laudos em PDF
-- =====================================================================
insert into storage.buckets (id, name, public) values ('arquivos','arquivos', false)
on conflict (id) do nothing;

drop policy if exists "arquivos leitura" on storage.objects;
create policy "arquivos leitura" on storage.objects for select to authenticated
  using (bucket_id = 'arquivos');
drop policy if exists "arquivos upload" on storage.objects;
create policy "arquivos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'arquivos');
drop policy if exists "arquivos update" on storage.objects;
create policy "arquivos update" on storage.objects for update to authenticated
  using (bucket_id = 'arquivos');

-- =====================================================================
-- Permissões de acesso pela API (o que cada um pode fazer continua definido pelas regras acima)
-- =====================================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.proximo_numero(text) to authenticated;
grant execute on function public.meu_perfil() to authenticated;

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
  with check (meu_perfil() in ('laboratorio','recebimento') and origem = 'Retorno de assistência');

-- =====================================================================
-- Diagnóstico estruturado da peça com anomalia (vai no laudo)
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- As listas de opções ficam na tabela config (chaves diag_defeitos, diag_testes, diag_causas, diag_semGarantia).
-- =====================================================================
alter table public.pecas add column if not exists defeitos jsonb not null default '[]'::jsonb;
alter table public.pecas add column if not exists testes jsonb not null default '[]'::jsonb;
alter table public.pecas add column if not exists causa text;
alter table public.pecas add column if not exists garantia_cobertura text check (garantia_cobertura in ('Coberta','Não coberta'));
alter table public.pecas add column if not exists garantia_motivo text;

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

-- =====================================================================
-- Recebimento: aviso de chegada (equipamentos disponíveis para retirada)
-- Novo perfil "recebimento": avisa que os equipamentos chegaram; o Laboratório
-- vê o aviso na Bipagem e ele sai sozinho quando as peças do pedido são bipadas.
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
do $$ declare c text; begin  -- remove a regra antiga de perfis, qualquer que seja o nome dela
  for c in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) ilike '%perfil%' loop
    execute format('alter table public.profiles drop constraint %I', c);
  end loop;
end $$;
alter table public.profiles add constraint profiles_perfil_check
  check (perfil in ('suporte','laboratorio','gestao','recebimento'));
create table if not exists public.chegadas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid references public.pedidos(id) on delete set null, -- nulo = chegou sem pedido
  pedido_numero text,
  cliente text,
  qtd int,
  observacao text,
  status text not null default 'Aguardando retirada'
    check (status in ('Aguardando retirada','Retirado','Cancelado')),
  criado_em timestamptz not null default now(),
  criado_por_nome text,
  retirado_em timestamptz,
  retirado_por_nome text,
  retirado_ref text
);
alter table public.chegadas enable row level security;
grant select, insert, update on public.chegadas to authenticated;
drop policy if exists "leitura autenticados" on public.chegadas;
create policy "leitura autenticados" on public.chegadas for select to authenticated using (true);
drop policy if exists "chegadas insert" on public.chegadas;
create policy "chegadas insert" on public.chegadas for insert to authenticated with check (true);
drop policy if exists "chegadas update" on public.chegadas;
create policy "chegadas update" on public.chegadas for update to authenticated using (true) with check (true);
do $$ begin
  begin alter publication supabase_realtime add table public.chegadas; exception when others then null; end;
end $$;

-- =====================================================================
-- Recebimento bipa os IDs (entrada oficial). A bipagem dele cria o aviso
-- "disponível para retirada" para o Laboratório (com a quantidade bipada).
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
alter table public.chegadas add column if not exists lote_sc_id uuid references public.lotes_sc(id) on delete set null;
alter table public.chegadas add column if not exists via text not null default 'aviso'; -- aviso | bipagem
drop policy if exists "pedidos insert retorno assistencia" on public.pedidos;
create policy "pedidos insert retorno assistencia" on public.pedidos for insert to authenticated
  with check (meu_perfil() in ('laboratorio','recebimento') and origem = 'Retorno de assistência');

-- =====================================================================
-- Start da análise: o Laboratório marca quando começou a verificar o pedido
-- (o pedido passa a "Em análise" e o Suporte/Gestão veem quem e desde quando).
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
alter table public.pedidos add column if not exists analise_iniciada_em timestamptz;
alter table public.pedidos add column if not exists analise_iniciada_por_nome text;

-- =====================================================================
-- Atendimentos do Suporte (tickets ATD-AAAA-0001)
-- O cliente chama, o Suporte registra o atendimento; ele termina resolvido
-- na conversa ou vira um pedido DEV/AST ligado ao ticket (pedidos.atendimento_id).
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
create table if not exists public.atendimentos (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,       -- ATD-2026-0001 (mesma numeração dos pedidos, tipo 'ATD')
  ano int not null,
  seq int not null,
  cliente text not null,
  contato_nome text,
  contato_telefone text,
  contato_email text,
  canal text not null default 'Telefone',      -- Telefone, WhatsApp, E-mail, Outro
  categoria text not null default 'Outros',     -- lista em config (atd_categorias)
  prioridade text not null default 'Normal' check (prioridade in ('Normal','Alta','Urgente')),
  assunto text not null,
  descricao text,
  seriais jsonb not null default '[]'::jsonb,   -- IDs citados pelo cliente
  status text not null default 'Aberto'
    check (status in ('Aberto','Em atendimento','Aguardando cliente','Virou pedido','Resolvido','Cancelado')),
  solucao text,
  criado_em timestamptz not null default now(),
  criado_por_nome text,
  primeira_resposta_em timestamptz,
  atualizado_em timestamptz not null default now(),
  encerrado_em timestamptz,
  encerrado_por_nome text
);
create table if not exists public.atendimento_interacoes (
  id uuid primary key default gen_random_uuid(),
  atendimento_id uuid not null references public.atendimentos(id) on delete cascade,
  tipo text not null default 'nota',            -- abertura, nota, contato, status, pedido, edicao
  texto text,
  em timestamptz not null default now(),
  por_nome text,
  criado_em timestamptz not null default now()
);
create index if not exists atendimento_interacoes_atd_idx on public.atendimento_interacoes(atendimento_id);
alter table public.pedidos add column if not exists atendimento_id uuid references public.atendimentos(id) on delete set null;
alter table public.pedidos add column if not exists chamado text;

alter table public.atendimentos enable row level security;
alter table public.atendimento_interacoes enable row level security;
grant select, insert, update on public.atendimentos to authenticated;
grant select, insert on public.atendimento_interacoes to authenticated;
drop policy if exists "leitura autenticados" on public.atendimentos;
create policy "leitura autenticados" on public.atendimentos for select to authenticated using (true);
drop policy if exists "atendimentos escrita" on public.atendimentos;
create policy "atendimentos escrita" on public.atendimentos for insert to authenticated with check (meu_perfil() in ('suporte','gestao'));
drop policy if exists "atendimentos update" on public.atendimentos;
create policy "atendimentos update" on public.atendimentos for update to authenticated
  using (meu_perfil() in ('suporte','gestao')) with check (meu_perfil() in ('suporte','gestao'));
drop policy if exists "leitura autenticados" on public.atendimento_interacoes;
create policy "leitura autenticados" on public.atendimento_interacoes for select to authenticated using (true);
drop policy if exists "interacoes insert" on public.atendimento_interacoes;
create policy "interacoes insert" on public.atendimento_interacoes for insert to authenticated with check (meu_perfil() in ('suporte','gestao'));
do $$ begin
  begin alter publication supabase_realtime add table public.atendimentos; exception when others then null; end;
  begin alter publication supabase_realtime add table public.atendimento_interacoes; exception when others then null; end;
end $$;

-- =====================================================================
-- Pendências de retorno encerradas sem retorno pelo Suporte
-- (cancelamento: o equipamento não vai voltar / pago pelo cliente),
-- com o alinhamento feito e o print ou comprovante anexado.
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
alter table public.pendencias_assist add column if not exists retorno_obs text;
alter table public.pendencias_assist add column if not exists retorno_anexos jsonb not null default '[]'::jsonb;
alter table public.pendencias_assist add column if not exists retorno_em timestamptz;
alter table public.pendencias_assist add column if not exists retorno_por_nome text;

-- =====================================================================
-- Cobrança das pendências de retorno: o Suporte registra cada contato
-- feito com o cliente (canal, situação, anotação e print), para ficar o
-- histórico mesmo quando o cliente não responde.
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
alter table public.pendencias_assist add column if not exists cobrancas jsonb not null default '[]'::jsonb;
alter table public.pendencias_assist add column if not exists cobranca_status text;
alter table public.pendencias_assist add column if not exists cobranca_em timestamptz;

-- ===== Análise por etapas: guarda a análise em andamento de cada peça (para continuar depois) =====
alter table public.pecas add column if not exists analise_rascunho jsonb;

-- E-mail "Resultado de Análise" enviado ao concluir a análise
alter table public.pedidos add column if not exists resultado_email_em timestamptz;
alter table public.pedidos add column if not exists resultado_email_para text;
alter table public.pedidos add column if not exists resultado_email_erro text;

-- =====================================================================
-- Perfil "tecnico": análise técnica das peças (Análise e baixa, Pedidos e laudos, Separação).
-- Rode uma vez no SQL Editor do Supabase.
-- =====================================================================
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) ilike '%perfil%' loop
    execute format('alter table public.profiles drop constraint %I', c);
  end loop;
end $$;
alter table public.profiles add constraint profiles_perfil_check
  check (perfil in ('suporte','laboratorio','gestao','recebimento','tecnico'));

-- =====================================================================
-- Triagem em lotes de 30 (só a operação, sem o Suporte): lote fechado e pedido aberto pela operação.
-- =====================================================================
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.lotes_sc'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) ilike '%status%' loop
    execute format('alter table public.lotes_sc drop constraint %I', c);
  end loop;
end $$;
alter table public.lotes_sc add constraint lotes_sc_status_check
  check (status in ('Recebendo','Lote fechado','Aguardando Suporte','Convertido em pedido','Encerrado','Cancelado'));
drop policy if exists "pedidos insert triagem" on public.pedidos;
create policy "pedidos insert triagem" on public.pedidos for insert to authenticated
  with check (meu_perfil() in ('laboratorio','recebimento','tecnico') and origem = 'Triagem em lotes');

-- Triagem em lotes: pedido de etiqueta na Zebra (o servidor de etiquetas imprime caixa + IDs).
alter table public.lotes_sc add column if not exists etiqueta_pedida_em timestamptz;
-- Triagem em lotes: tipo de chip da caixa (Chip grande / Nano chip), sai na etiqueta.
alter table public.lotes_sc add column if not exists chip text;

-- Reimpressão da etiqueta de recebimento (Zebra): o sistema marca a data; o servidor de etiquetas põe na fila.
alter table public.chegadas add column if not exists etiqueta_pedida_em timestamptz;

-- =====================================================================
-- Destinação da triagem interna em caixas (de 30, por modelo + chip), com etiqueta na Zebra:
--   EST = estoque (reutilização) · REP = reparo no laboratório · DESC = descarte.
-- Peça boa → EST; com anomalia → REP. No reparo: salvou → EST; não salvou → DESC.
-- =====================================================================
create table if not exists public.caixas (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,            -- EST-2026-0001 / REP-2026-0001 / DESC-2026-0001
  tipo text not null check (tipo in ('EST','REP','DESC')),
  ano int, seq int,
  modelo text,
  chip text,
  status text not null default 'Aberta' check (status in ('Aberta','Fechada','Cancelada')),
  qtd int not null default 0,
  criado_em timestamptz not null default now(),
  criado_por_nome text,
  fechado_em timestamptz,
  fechado_por_nome text,
  etiqueta_pedida_em timestamptz
);
alter table public.caixas enable row level security;
grant select, insert, update on public.caixas to authenticated;
drop policy if exists "caixas leitura" on public.caixas;
create policy "caixas leitura" on public.caixas for select to authenticated using (true);
drop policy if exists "caixas escrita" on public.caixas;
create policy "caixas escrita" on public.caixas for all to authenticated using (true) with check (true);
do $$ begin
  begin alter publication supabase_realtime add table public.caixas; exception when others then null; end;
end $$;
alter table public.pecas add column if not exists caixa_id uuid references public.caixas(id) on delete set null;
alter table public.pecas add column if not exists caixa_reparo_id uuid references public.caixas(id) on delete set null;
alter table public.pecas add column if not exists reparo_resultado text; -- Salvou | Não salvou
alter table public.pecas add column if not exists reparo_em timestamptz;
alter table public.pecas add column if not exists reparo_por_nome text;

-- Reparo feito pelo técnico na análise (peça com defeito que foi consertada → estoque): o que foi feito
alter table pecas add column if not exists reparo_descricao text;

-- Assinaturas do laudo: quem fez triagem / análise / reparo (nome do cadastro, só no laudo) e quem validou
alter table pecas add column if not exists assinaturas jsonb;
alter table pecas add column if not exists fotos_reparo jsonb not null default '[]'::jsonb;  -- fotos do conserto (só no laudo interno)
alter table pedidos add column if not exists validado_por jsonb;
