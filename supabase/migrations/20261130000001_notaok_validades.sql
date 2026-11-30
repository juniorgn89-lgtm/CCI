-- ============================================================================
-- Validade dos produtos, vinda do NotaOK (Estoques › Produtos: o que vence
-- primeiro e o que vai para a frente da prateleira).
--
-- O recebedor digita a validade de cada item ao conferir a nota no NotaOK. O
-- espelho das notas (porta notaok-pedidos, ação notas_espelho) traz, em cada
-- nota conferida, os itens com validade: cada linha é um "lote" (uma entrada).
-- A nota chega de novo → os lotes dela são trocados pelos novos.
--
-- Diferente do espelho das notas (só 90 dias), os lotes ficam enquanto a
-- validade não passou há mais de 90 dias: produto de validade longa continua
-- na prateleira muito depois de a nota ser lançada.
--
-- produto_codigo = código interno do produto no ERP (o mesmo do Visor). A
-- quantidade é a da NOTA (pode estar em caixa); o Visor estima o que sobra.
--
-- Rodar no SQL Editor do Visor. Pode rodar de novo.
-- ============================================================================

create table if not exists public.notaok_validades (
  rede_id         uuid not null references public.redes(id) on delete cascade,
  nota_chave      text not null check (nota_chave ~ '^[0-9]{44}$'),
  seq             int  not null,
  empresa_codigo  int,
  produto_codigo  int,
  referencia      text,
  codigo_barras   text,
  descricao       text,
  quantidade      numeric(14,4),
  validade        date not null,
  entrada         date,                -- conferência no recebimento (ou emissão da nota)
  atualizado_em   timestamptz not null default now(),
  primary key (rede_id, nota_chave, seq)
);
create index if not exists notaok_validades_produto_idx on public.notaok_validades (rede_id, empresa_codigo, produto_codigo);
create index if not exists notaok_validades_validade_idx on public.notaok_validades (rede_id, validade);

alter table public.notaok_validades enable row level security;
revoke all on public.notaok_validades from anon, authenticated;
grant select on public.notaok_validades to authenticated;
drop policy if exists notaok_validades_select on public.notaok_validades;
create policy notaok_validades_select on public.notaok_validades for select to authenticated
  using (rede_id in (select public.redes_legiveis()));
