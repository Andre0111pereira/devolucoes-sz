-- =====================================================================
-- Cobrança das pendências de retorno: o Suporte registra cada contato
-- feito com o cliente (canal, situação, anotação e print), para ficar o
-- histórico mesmo quando o cliente não responde.
-- Rode uma vez no SQL Editor do Supabase (também está no fim do schema.sql).
-- =====================================================================
alter table public.pendencias_assist add column if not exists cobrancas jsonb not null default '[]'::jsonb;
alter table public.pendencias_assist add column if not exists cobranca_status text;
alter table public.pendencias_assist add column if not exists cobranca_em timestamptz;
