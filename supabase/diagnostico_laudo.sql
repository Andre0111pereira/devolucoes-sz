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
