import type { ProductAnalyticsRow } from '@/pages/Estoques/hooks/useEstoqueAnalytics'
import type { LoteValidadeRow } from '@/api/supabase/validades'

/**
 * Validade dos produtos a partir dos lotes do NotaOK.
 *
 * O ERP não diz de QUAL lote saiu cada venda. Então o que sobra de cada lote é
 * ESTIMADO como a prateleira deveria girar: o lote mais antigo vende primeiro;
 * o saldo de hoje fica nos lotes mais novos. Se a nota veio em caixa e o
 * estoque é em unidade, a conta tende a deixar lotes antigos "ainda no
 * estoque" — o erro cai para o lado seguro (mais alerta para conferir, nunca
 * menos). A validade em si é a digitada no recebimento.
 */

/** Dias para "vencendo". */
export const DIAS_VENCENDO = 30

export interface LoteEstimado {
  chave: string
  validade: string
  entrada: string | null
  /** Quantidade da nota. */
  quantidade: number | null
  /** Quanto deste lote ainda deve estar no estoque (estimado). */
  restante: number
  /** Dias até vencer (negativo = vencido). */
  dias: number
}

export interface ValidadeProduto {
  /** Todos os lotes do produto, do que vence primeiro ao último. */
  lotes: LoteEstimado[]
  /** Lote no estoque que vence primeiro (o que vai para a frente da prateleira). */
  proxima: LoteEstimado | null
}

export type FaixaValidade = 'vencido' | 'vencendo' | 'atencao' | 'ok'
export const faixaValidade = (dias: number): FaixaValidade => (dias < 0 ? 'vencido' : dias <= DIAS_VENCENDO ? 'vencendo' : dias <= 60 ? 'atencao' : 'ok')

const diasEntre = (de: string, ate: string) => {
  const [a, b] = [de, ate].map((s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) })
  return Math.round((b - a) / 86400_000)
}
const semZeros = (s: string | null | undefined) => (s ?? '').trim().replace(/^0+/, '')

export const montarValidades = (produtos: ProductAnalyticsRow[], lotes: LoteValidadeRow[], hoje: string): Map<number, ValidadeProduto> => {
  const out = new Map<number, ValidadeProduto>()
  if (lotes.length === 0) return out
  // Item da nota → produto: código interno do ERP; senão Ref.; senão código de barras.
  const porCodigo = new Map(produtos.map((p) => [p.produtoCodigo, p]))
  const porRef = new Map(produtos.filter((p) => semZeros(p.codigoSku)).map((p) => [semZeros(p.codigoSku), p]))
  const porBarras = new Map(produtos.filter((p) => p.codigoBarras).map((p) => [p.codigoBarras, p]))
  const doProduto = new Map<number, LoteValidadeRow[]>()
  for (const l of lotes) {
    const p = (l.produto_codigo != null ? porCodigo.get(l.produto_codigo) : undefined)
      ?? (semZeros(l.referencia) ? porRef.get(semZeros(l.referencia)) : undefined)
      ?? (l.codigo_barras ? porBarras.get(l.codigo_barras.trim()) : undefined)
    if (!p) continue
    const lista = doProduto.get(p.produtoCodigo) ?? []
    lista.push(l)
    doProduto.set(p.produtoCodigo, lista)
  }
  for (const [codigo, ls] of doProduto) {
    const p = porCodigo.get(codigo)!
    // Do mais novo para o mais antigo: o saldo de hoje fica nos mais novos.
    const porEntrada = [...ls].sort((a, b) => (b.entrada ?? b.validade).localeCompare(a.entrada ?? a.validade))
    let sobra = Math.max(0, p.saldoAtual)
    const est: LoteEstimado[] = porEntrada.map((l) => {
      const qtd = l.quantidade != null && l.quantidade > 0 ? l.quantidade : null
      const restante = Math.min(qtd ?? sobra, sobra)
      sobra -= restante
      return { chave: `${l.nota_chave}:${l.seq}`, validade: l.validade, entrada: l.entrada, quantidade: qtd, restante, dias: diasEntre(hoje, l.validade) }
    })
    est.sort((a, b) => a.validade.localeCompare(b.validade))
    out.set(codigo, { lotes: est, proxima: est.find((l) => l.restante > 0) ?? null })
  }
  return out
}

/** "vence em 12 dias" / "vence hoje" / "vencido há 3 dias". */
export const textoDias = (dias: number) =>
  dias < 0 ? `vencido há ${-dias} ${dias === -1 ? 'dia' : 'dias'}` : dias === 0 ? 'vence hoje' : `vence em ${dias} ${dias === 1 ? 'dia' : 'dias'}`

/** Filtro de vencimento da tabela: vencidos ou "vence em até N dias". */
export type FiltroVencimento = 'vencidos' | 7 | 15 | 30 | 60
export const FILTROS_VENCIMENTO: { v: FiltroVencimento; l: string }[] = [
  { v: 'vencidos', l: 'Vencidos' },
  { v: 7, l: 'Até 7 dias' },
  { v: 15, l: 'Até 15 dias' },
  { v: 30, l: 'Até 30 dias' },
  { v: 60, l: 'Até 60 dias' },
]
const loteCasa = (dias: number, f: FiltroVencimento) => (f === 'vencidos' ? dias < 0 : dias >= 0 && dias <= f)

/** Lotes que ainda devem estar no estoque e caem no filtro. */
export const lotesNoFiltro = (v: ValidadeProduto | undefined, f: FiltroVencimento) =>
  (v?.lotes ?? []).filter((l) => l.restante > 0 && loteCasa(l.dias, f))
