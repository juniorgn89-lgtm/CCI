import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchValidades } from '@/api/supabase/validades'
import { useTenantStore } from '@/store/tenant'
import { todayLocal } from '@/lib/period'
import type { ProductAnalyticsRow } from '@/pages/Estoques/hooks/useEstoqueAnalytics'
import { montarValidades, type ValidadeProduto } from '@/pages/Estoques/lib/validade'

const menosDias = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d - n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

/**
 * Validade de cada produto do posto (lotes digitados no NotaOK). `temDados` =
 * o posto tem ao menos um lote — sem isso a coluna e as situações de validade
 * não aparecem.
 */
const useValidades = (empresaCodigo: number | null, produtos: ProductAnalyticsRow[]) => {
  const redeId = useTenantStore((s) => s.rede?.id ?? null)
  const hoje = todayLocal()
  const desde = menosDias(hoje, 90)
  const q = useQuery({
    queryKey: ['notaok-validades', redeId, empresaCodigo, desde],
    queryFn: () => fetchValidades(redeId!, empresaCodigo!, desde),
    enabled: !!redeId && empresaCodigo != null,
    staleTime: 10 * 60_000,
  })
  const porProduto = useMemo<Map<number, ValidadeProduto>>(() => montarValidades(produtos, q.data?.lotes ?? [], hoje), [produtos, q.data, hoje])
  return { porProduto, temDados: porProduto.size > 0, carregando: q.isLoading }
}

export default useValidades
