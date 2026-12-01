import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchEmpresas } from '@/api/endpoints/empresas'
import { nomeLegivel } from '@/lib/nomeLegivel'
import { usePodeCriarTarefa } from '@/pages/Financeiro/components/shared/tarefaTitulos'
import { montarTarefaPreco } from '@/pages/Estoques/lib/tarefaPreco'
import { montarRelatorioEstoque } from '@/pages/Estoques/lib/relatorioEstoque'
import RelatorioEstoqueModal from '@/pages/Estoques/components/RelatorioEstoqueModal'
import { useFiltrosColuna, type DefColuna } from '@/lib/filtroColuna'
import { AvisoFiltros } from '@/components/tables/FiltroColuna'
import InfoHint from '@/components/ui/InfoHint'
import BalaoAcao from '@/components/ui/BalaoAcao'
import { Search, Package, ShoppingCart, X, CheckCircle2, ClipboardPlus, Loader2, Lightbulb, FileBarChart, CalendarClock } from 'lucide-react'

// O formulário é o mesmo do módulo Tarefas (carrega só quando abrir).
const TarefaForm = lazy(() => import('@/pages/Gestao/Tarefas').then((m) => ({ default: m.TarefaForm })))
import { Link } from 'react-router-dom'
import { useFilterStore } from '@/store/filters'
import useVisivel from '@/hooks/useVisivel'
import GerarPedidoEstoque from '@/pages/Estoques/components/GerarPedidoEstoque'
import useUltimaCompra, { ULTIMA_COMPRA_DIAS, type UltimaCompra } from '@/pages/Estoques/hooks/useUltimaCompra'
import { variacaoUltimaCompra, faixaVariacao, analisarProdutos, TIPOS, ORDEM_TIPOS, type TipoAchado, type Achado } from '@/pages/Estoques/lib/analiseProdutos'
import { formatCurrency } from '@/lib/formatters'
import DataTable, { type Column } from '@/components/tables/DataTable'
import HeatmapCell from '@/components/tables/HeatmapCell'
import TableSummaryStrip from '@/components/tables/TableSummaryStrip'
import { cn } from '@/lib/utils'
import { formatCurrencyInt } from '@/lib/formatters'
import type { ProductAnalyticsRow } from '@/pages/Estoques/hooks/useEstoqueAnalytics'
import ProdutoDetalheModal from '@/pages/Estoques/components/ProdutoDetalheModal'
import useValidades from '@/pages/Estoques/hooks/useValidades'
import { faixaValidade, textoDias, lotesNoFiltro, FILTROS_VENCIMENTO, type FiltroVencimento, type ValidadeProduto } from '@/pages/Estoques/lib/validade'
import { fmtUnidades, fmtDataBR, casaBusca, casaSituacao, classificarProdutos, type SituacaoProduto as Situacao, type AbrirProdutos } from '@/pages/Estoques/components/estoqueComum'
import SituacaoSelect from '@/pages/Estoques/components/SituacaoSelect'
import { SETOR_ESTOQUE_LABEL, type SetorEstoque } from '@/pages/Estoques/hooks/useSetorProduto'
import { todayLocal } from '@/lib/period'

interface Selecao { ativo: boolean; marcados: Set<number>; alternar: (c: number) => void }
const caixaCls = 'h-4 w-4 cursor-pointer rounded border-gray-300 accent-[#0d9488] dark:border-[#3e4c63]'
const colunaCaixa = (sel: Selecao): Column<ProductAnalyticsRow> => ({
  key: '_sel', label: '', className: 'w-10',
  render: (r) => (
    <span onClick={(e) => e.stopPropagation()} className="inline-flex">
      <input type="checkbox" className={caixaCls} aria-label={`Selecionar ${r.produtoNome}`} checked={sel.marcados.has(r.produtoCodigo)} onChange={() => sel.alternar(r.produtoCodigo)} />
    </span>
  ),
})

const COR_FAIXA = { alta: 'text-red-600 dark:text-[#e3a3a3]', subiu: 'text-amber-600 dark:text-amber-300', caiu: 'text-sky-700 dark:text-[#9db5d6]', normal: 'text-gray-800 dark:text-gray-100' } as const

/** Preço de venda por unidade: o do cadastro; sem ele, o médio das vendas. */
const precoVenda = (r: ProductAnalyticsRow) => (r.precoVendaCadastro > 0 ? r.precoVendaCadastro : r.precoMedioVenda)

const COR_VALIDADE = { vencido: 'text-red-600 dark:text-red-400', vencendo: 'text-amber-600 dark:text-amber-300', atencao: 'text-gray-700 dark:text-gray-200', ok: 'text-gray-500 dark:text-gray-400' } as const

const colunaValidade = (validade: Map<number, ValidadeProduto>): Column<ProductAnalyticsRow> => ({
  key: '_validade', label: 'Data de validade', align: 'right', sortable: true,
  help: 'A data de vencimento que vence primeiro entre o que ainda deve estar no estoque (digitada na conferência da nota, no NotaOK), e quanto há desse lote. Qual lote ainda está no estoque é ESTIMADO: o mais antigo vende primeiro. Clique na linha para ver todos os lotes.',
  render: (r) => {
    const p = validade.get(r.produtoCodigo)?.proxima
    if (!p) return <span className="text-gray-400">—</span>
    return (
      <span className="block leading-tight">
        <span className={cn('block tabular-nums font-semibold', COR_VALIDADE[faixaValidade(p.dias)])}>{fmtDataBR(p.validade)}</span>
        <span className={cn('block text-[10.5px]', COR_VALIDADE[faixaValidade(p.dias)])}>{textoDias(p.dias)} · ~{fmtUnidades(p.restante)} un.</span>
      </span>
    )
  },
})

const buildColumns = (janelaDias: number, sel: Selecao, ultima: Map<number, UltimaCompra>, historico: Map<number, UltimaCompra[]>, detalheDe: (codigo: number) => string | undefined, validade: Map<number, ValidadeProduto> | null): Column<ProductAnalyticsRow>[] => [
  ...(sel.ativo ? [colunaCaixa(sel)] : []),
  {
    key: 'produtoNome', label: 'Produto', sortable: true,
    help: 'Nome do produto no cadastro do ERP. Embaixo: a referência interna (Ref.) e o código de barras. Clique na linha para ver o detalhe.',
    render: (r) => (
      <span>
        <span className="block font-medium">{r.produtoNome}</span>
        <span className="block font-mono text-[10.5px] text-gray-400">{[r.codigoSku && `Ref. ${r.codigoSku}`, r.codigoBarras].filter(Boolean).join(' · ') || '—'}</span>
        {detalheDe(r.produtoCodigo) && <span className="mt-1 block max-w-[460px] whitespace-normal text-[11.5px] leading-snug text-amber-700 dark:text-amber-300">{detalheDe(r.produtoCodigo)}</span>}
      </span>
    ),
  },
  { key: 'categoria', label: 'Categoria', sortable: true, help: 'Grupo do produto no cadastro do ERP (ex.: Cervejas, Lubrificantes).', render: (r) => <span className="text-xs text-gray-500 dark:text-gray-400">{r.categoria}</span> },
  {
    key: 'saldoAtual', label: 'Saldo', align: 'right', sortable: true,
    help: 'Quantidade em estoque agora, segundo o ERP. Vermelho: zerado ou negativo (vendeu sem nota de entrada lançada). Âmbar: abaixo do mínimo cadastrado no ERP.',
    render: (r) => <span className={cn('tabular-nums font-semibold', r.saldoAtual < 0 ? 'text-red-700 dark:text-red-300' : r.saldoAtual === 0 ? 'text-red-600 dark:text-red-400' : r.estoqueMinimo > 0 && r.saldoAtual < r.estoqueMinimo ? 'text-amber-600 dark:text-amber-400' : '')}>{fmtUnidades(r.saldoAtual)}</span>,
  },
  ...(validade ? [colunaValidade(validade)] : []),
  {
    key: '_ultimaCompra', label: 'Custo últ. compra', align: 'right', sortable: true,
    help: `Custo unitário na última nota de entrada do produto neste posto (últimos ${ULTIMA_COMPRA_DIAS} dias), com a data. Vermelho com ▲: 20% ou mais acima do normal (mediana das compras anteriores do ano); âmbar: subiu de 5% a 20%; azul com ▼: 20% ou mais abaixo. Sem nota no período: —.`,
    render: (r) => {
      const u = ultima.get(r.produtoCodigo)
      if (!u) return <span className="text-gray-400">—</span>
      const vc = variacaoUltimaCompra(historico.get(r.produtoCodigo))
      const faixa = vc ? faixaVariacao(vc.varia) : 'normal'
      const pct = vc ? Math.abs(vc.varia * 100).toFixed(0) : ''
      const celula = (
        <span className="inline-flex flex-col items-end leading-tight">
          <span className={cn('font-semibold tabular-nums', COR_FAIXA[faixa])}>{formatCurrency(u.custo)}</span>
          {faixa !== 'normal' && vc
            ? <span className={cn('text-[10.5px] font-semibold', COR_FAIXA[faixa])}>{vc.varia > 0 ? '▲' : '▼'} {pct}% {vc.varia > 0 ? 'acima' : 'abaixo'} do normal</span>
            : null}
          <span className="text-[10.5px] tabular-nums text-gray-400">nota de {fmtDataBR(u.data)}</span>
        </span>
      )
      if (faixa === 'normal' || !vc) return celula
      // Balão ao parar o mouse: a conta inteira, em português de dono.
      return (
        <BalaoAcao atraso={300} lado="left" texto={<>Esta nota custou <b>{formatCurrency(u.custo)}</b>, {pct}% {vc.varia > 0 ? 'acima' : 'abaixo'} do normal deste produto (<b>{formatCurrency(vc.normal)}</b>, o meio das compras anteriores do ano). {vc.varia > 0 ? 'Confira a nota e, se o aumento for real, veja se o preço de venda acompanhou.' : 'Confira a nota: pode ser erro de digitação ou de unidade.'}</>}>
          {celula}
        </BalaoAcao>
      )
    },
  },
  {
    key: '_precoVenda', label: 'Preço de venda', align: 'right', sortable: true,
    help: 'Preço de venda por unidade no cadastro do ERP. Sem preço no cadastro: o preço médio das vendas dos últimos 6 meses (marcado "média").',
    render: (r) => precoVenda(r) > 0
      ? <span className="inline-flex flex-col items-end leading-tight"><span className="tabular-nums font-semibold text-gray-800 dark:text-gray-100">{formatCurrency(precoVenda(r))}</span>{r.precoVendaCadastro <= 0 && <span className="text-[10.5px] text-gray-400">média</span>}</span>
      : <span className="text-gray-400">—</span>,
  },
  { key: 'valorEstoque', label: 'Valor em estoque', align: 'right', sortable: true, help: 'Saldo × custo unitário (o do cadastro; sem ele, o custo médio das vendas). Quanto dinheiro está parado neste produto.', render: (r) => <span className="tabular-nums text-gray-700 dark:text-gray-300">{formatCurrencyInt(r.valorEstoque)}</span> },
  { key: 'vendasJanela', label: `Vendido ${janelaDias}d`, align: 'right', sortable: true, help: `Quantidade vendida nos últimos ${janelaDias} dias.`, render: (r) => <span className="tabular-nums">{r.vendasJanela > 0 ? fmtUnidades(r.vendasJanela) : '—'}</span> },
  { key: 'receitaJanela', label: `Valor vendido ${janelaDias}d`, align: 'right', sortable: true, help: `Quanto entrou em vendas deste produto nos últimos ${janelaDias} dias (R$).`, render: (r) => <span className="tabular-nums font-semibold text-gray-800 dark:text-gray-100">{r.receitaJanela > 0 ? formatCurrencyInt(r.receitaJanela) : '—'}</span> },
  { key: 'mediaDiariaVendas', label: 'Média/dia', align: 'right', sortable: true, help: 'Média vendida por dia na janela de cálculo.', render: (r) => <span className="tabular-nums text-gray-700 dark:text-gray-300">{r.mediaDiariaVendas > 0 ? fmtUnidades(r.mediaDiariaVendas) : '—'}</span> },
  {
    key: 'giroJanela', label: 'Giro', align: 'right', sortable: true,
    help: 'Vendido ÷ estoque médio na janela. Acima de 2x o produto roda bem; abaixo de 0,5x está quase parado (dinheiro empatado).',
    render: (r) => <HeatmapCell value={r.giroJanela} min={0} max={2} formatted={r.giroJanela > 0 ? `${r.giroJanela.toFixed(2)}x` : '—'} />,
  },
  { key: 'ultimaVenda', label: 'Última venda', align: 'right', sortable: true, help: 'Data da venda mais recente do produto neste posto.', render: (r) => <span className="tabular-nums text-gray-500 dark:text-gray-400">{fmtDataBR(r.ultimaVenda)}</span> },
]

/**
 * Produtos do posto numa lista só (antes: Estoque geral + Giro + Média de
 * venda, a mesma lista em 3 abas). Estoque e venda lado a lado; preço do
 * cadastro, mês de pico e o mês a mês ficam no detalhe (clique na linha).
 */
const ProdutosEstoque = ({ data, janelaDias, coberturaDias, setorDe, filtroInicial }: {
  data: ProductAnalyticsRow[]
  categorias: string[]
  janelaDias: number
  coberturaDias: number
  setorDe: (codigo: number) => SetorEstoque
  /** Vindo de um bloco da Visão Geral: abre já filtrado igual. */
  filtroInicial?: AbrirProdutos | null
}) => {
  const hoje = todayLocal()
  const [busca, setBusca] = useState('')
  const [situacao, setSituacao] = useState<Situacao>(filtroInicial?.situacao ?? 'todos')
  const [setor, setSetor] = useState<SetorEstoque | ''>(filtroInicial?.setor && filtroInicial.setor !== 'combustivel' ? filtroInicial.setor : '')
  // Guarda só o código: o detalhe lê a linha ATUAL (não congela dado em carregamento).
  const [abertoCodigo, setAbertoCodigo] = useState<number | null>(null)
  const aberto = abertoCodigo == null ? null : data.find((r) => r.produtoCodigo === abertoCodigo) ?? null
  // Pedido de compra direto daqui (rede com Compras à vista): caixinhas + botão no detalhe.
  const comprasVisivel = useVisivel().modulo('/compras')
  const empresaCodigo = useFilterStore((st) => (st.empresaCodigos.length === 1 ? st.empresaCodigos[0] : null))
  const podePedir = comprasVisivel && empresaCodigo != null
  // Tarefa "baixar o preço" (rede com Tarefas + quem pode criar tarefa).
  const podeTarefa = usePodeCriarTarefa() && empresaCodigo != null
  const [tarefaDe, setTarefaDe] = useState<ProductAnalyticsRow[] | null>(null)
  const [tarefaOk, setTarefaOk] = useState<string | null>(null)
  const qc = useQueryClient()
  const { data: empresasData } = useQuery({ queryKey: ['empresas'], queryFn: () => fetchEmpresas(), staleTime: 10 * 60 * 1000 })
  const nomePosto = (() => {
    const e = (empresasData?.resultados ?? []).find((x) => x.empresaCodigo === empresaCodigo)
    return e ? nomeLegivel(e.fantasia || e.razao || `Posto ${empresaCodigo}`) : `Posto ${empresaCodigo}`
  })()
  const selecionar = podePedir || podeTarefa
  const [marcados, setMarcados] = useState<Set<number>>(() => new Set())
  const alternar = (c: number) => setMarcados((m) => { const n = new Set(m); if (n.has(c)) n.delete(c); else n.add(c); return n })
  const [pedidoDe, setPedidoDe] = useState<ProductAnalyticsRow[] | null>(null)
  const [pedidoOk, setPedidoOk] = useState(false)
  const empresaUltima = useFilterStore((st) => (st.empresaCodigos.length === 1 ? st.empresaCodigos[0] : null))
  const { porProduto: ultimaCompra, historico: historicoCompras, carregando: carregandoCompras } = useUltimaCompra(empresaUltima)
  // Sinais da análise viram filtro da própria tabela (um por vez).
  const [sinal, setSinal] = useState<TipoAchado | null>(null)
  // Relatório "Analisar estoque" (posto inteiro, automotivos e conveniência).
  const [relatorioAberto, setRelatorioAberto] = useState(false)


  // Curva ABC e Giro × Margem: calculadas sobre o setor escolhido (ou o posto todo).
  // Validade dos lotes (NotaOK). Sem nenhum lote no posto: nada de validade na tela.
  const { porProduto: validade, temDados: temValidade, carregando: carregandoValidade } = useValidades(empresaUltima, data)
  // Filtro de vencimento (botões próprios, somam com setor/busca/situação).
  const [venc, setVenc] = useState<FiltroVencimento | null>(null)
  const classe = useMemo(() => classificarProdutos(setor ? data.filter((r) => setorDe(r.produtoCodigo) === setor) : data), [data, setor, setorDe])
  const base = useMemo(() => {
    const lista = data.filter((r) => (!setor || setorDe(r.produtoCodigo) === setor) && casaBusca(r, busca) && casaSituacao(r, situacao, coberturaDias, hoje, classe, validade) && (venc == null || lotesNoFiltro(validade.get(r.produtoCodigo), venc).length > 0))
    // Ordem conforme a pergunta: mais vendidos pela venda; curva ABC pelo faturamento; o resto pelo dinheiro em estoque.
    if (situacao === 'mais_vendidos') return lista.sort((a, b) => b.vendasJanela - a.vendasJanela)
    // Validade: o que vence primeiro no topo (é o que vai para a frente da prateleira).
    if (venc != null || situacao === 'vencendo' || situacao === 'vencidos' || situacao === 'com_validade') {
      return lista.sort((a, b) => (validade.get(a.produtoCodigo)?.proxima?.validade ?? '9').localeCompare(validade.get(b.produtoCodigo)?.proxima?.validade ?? '9'))
    }
    if (situacao === 'abc_a' || situacao === 'abc_b' || situacao === 'abc_c') return lista.sort((a, b) => b.receitaUltimos6m - a.receitaUltimos6m)
    return lista.sort((a, b) => b.valorEstoque - a.valorEstoque)
  }, [data, busca, situacao, setor, setorDe, coberturaDias, hoje, classe, validade, venc])
  // Contagem e dinheiro em jogo de cada botão de vencimento (sobre setor + busca).
  const resumoVenc = useMemo(() => {
    const lista = data.filter((r) => (!setor || setorDe(r.produtoCodigo) === setor) && casaBusca(r, busca))
    return new Map(FILTROS_VENCIMENTO.map(({ v }) => {
      let produtos = 0, unidades = 0, valor = 0
      for (const r of lista) {
        const ls = lotesNoFiltro(validade.get(r.produtoCodigo), v)
        if (ls.length === 0) continue
        produtos++
        const un = ls.reduce((a, l) => a + l.restante, 0)
        unidades += un
        valor += un * (r.precoCustoCadastro > 0 ? r.precoCustoCadastro : r.custoMedio)
      }
      return [v, { produtos, unidades, valor }]
    }))
  }, [data, setor, setorDe, busca, validade])
  // Sinais sobre a lista atual (setor, busca e situação): quantos produtos caem em cada um.
  const porSinal = useMemo(() => {
    const m = new Map<TipoAchado, Map<number, Achado>>(ORDEM_TIPOS.map((t) => [t, new Map()]))
    for (const a of analisarProdutos(base, historicoCompras)) m.get(a.tipo)!.set(a.produto.produtoCodigo, a)
    return m
  }, [base, historicoCompras])
  const doSinal = sinal ? porSinal.get(sinal)! : null
  const columns = buildColumns(janelaDias, { ativo: selecionar, marcados, alternar }, ultimaCompra, historicoCompras, (c) => doSinal?.get(c)?.detalhe, temValidade ? validade : null)
  // Custo da última compra vira campo da linha para a coluna poder ordenar (sem nota = vai para o fim).
  // Com um sinal ligado: só os produtos do sinal, do maior valor em jogo para o menor.
  const linhasBase = useMemo(() => {
    const lista = doSinal ? base.filter((r) => doSinal.has(r.produtoCodigo)).sort((a, b) => doSinal.get(b.produtoCodigo)!.impacto - doSinal.get(a.produtoCodigo)!.impacto) : base
    return lista.map((r) => ({ ...r, _ultimaCompra: ultimaCompra.get(r.produtoCodigo)?.custo ?? null, _precoVenda: precoVenda(r), _validade: validade.get(r.produtoCodigo)?.proxima?.validade ?? null }))
  }, [base, ultimaCompra, doSinal, validade])

  // Filtro estilo Excel em todas as colunas: o valor como aparece na tela; a ordem, pelo número.
  type Linha = (typeof linhasBase)[number]
  const num = (v: number) => String(Math.round(v * 1000) + 1e12).padStart(16, '0')
  const COLS = useMemo<Record<string, DefColuna<Linha>>>(() => ({
    produtoNome: (r) => r.produtoNome,
    categoria: (r) => r.categoria,
    saldoAtual: { valor: (r) => fmtUnidades(r.saldoAtual), ordem: (r) => num(r.saldoAtual) },
    _ultimaCompra: { valor: (r) => (r._ultimaCompra != null ? formatCurrency(r._ultimaCompra) : 'sem nota'), ordem: (r) => num(r._ultimaCompra ?? -1) },
    _precoVenda: { valor: (r) => (r._precoVenda > 0 ? formatCurrency(r._precoVenda) : 'sem preço'), ordem: (r) => num(r._precoVenda) },
    receitaJanela: { valor: (r) => (r.receitaJanela > 0 ? formatCurrencyInt(r.receitaJanela) : 'sem venda'), ordem: (r) => num(r.receitaJanela) },
    valorEstoque: { valor: (r) => formatCurrencyInt(r.valorEstoque), ordem: (r) => num(r.valorEstoque) },
    vendasJanela: { valor: (r) => (r.vendasJanela > 0 ? fmtUnidades(r.vendasJanela) : 'sem venda'), ordem: (r) => num(r.vendasJanela) },
    mediaDiariaVendas: { valor: (r) => (r.mediaDiariaVendas > 0 ? fmtUnidades(r.mediaDiariaVendas) : 'sem venda'), ordem: (r) => num(r.mediaDiariaVendas) },
    giroJanela: { valor: (r) => (r.giroJanela >= 2 ? 'Roda bem (2x ou mais)' : r.giroJanela >= 0.5 ? 'Normal (0,5x a 2x)' : r.giroJanela > 0 ? 'Quase parado (abaixo de 0,5x)' : 'Sem giro'), ordem: (r) => num(-r.giroJanela) },
    ultimaVenda: { valor: (r) => fmtDataBR(r.ultimaVenda), ordem: (r) => String(r.ultimaVenda ?? '') },
    _validade: { valor: (r) => (r._validade ? fmtDataBR(r._validade) : 'sem validade'), ordem: (r) => r._validade ?? '9999' },
  }), [])
  const fc = useFiltrosColuna(linhasBase, COLS)
  const linhas = fc.filtradas
  const filtered = linhas
  // Vindo de um bloco da Visão Geral com categoria: abre com o funil da Categoria já marcado.
  useEffect(() => {
    if (filtroInicial?.categoria) fc.de('categoria').aplicar(new Set([filtroInicial.categoria]))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir
  }, [])

  const totais = useMemo(() => ({
    valor: filtered.reduce((s, r) => s + r.valorEstoque, 0),
    unidades: filtered.reduce((s, r) => s + Math.max(0, r.saldoAtual), 0),
    vendido: filtered.reduce((s, r) => s + r.vendasJanela, 0),
    receita: filtered.reduce((s, r) => s + r.receitaJanela, 0),
    semMov: filtered.filter((r) => r.vendasJanela === 0).length,
  }), [filtered])

  const filtrando = busca.trim() !== '' || situacao !== 'todos' || setor !== '' || fc.qtdAtivos > 0 || sinal != null || venc != null
  const limparTudo = () => { setBusca(''); setSituacao('todos'); setSetor(''); setSinal(null); setVenc(null); fc.limpar() }

  return (
    <div className="space-y-4">
      <TableSummaryStrip
        icon={Package}
        iconColor="text-blue-600"
        iconBg="bg-blue-100 dark:bg-blue-900/40"
        title="Produtos do posto"
        titleHint={`Estoque e venda de cada produto. Vendido, média por dia e giro usam os últimos ${janelaDias} dias. Giro = vendido ÷ estoque médio: acima de 2x o produto roda bem; abaixo de 0,5x está quase parado (capital empatado). Clique num produto para ver preço, margem e as vendas mês a mês.`}
        subtitle={`${filtered.length} de ${data.length} produtos`}
        accentGradient="bg-gradient-to-r from-blue-50/60 to-white dark:from-blue-950/20 dark:to-gray-900"
        metrics={[
          { label: 'Valor em estoque', value: formatCurrencyInt(totais.valor), color: 'text-blue-600 dark:text-blue-400' },
          { label: 'Unidades em estoque', value: fmtUnidades(totais.unidades) },
          { label: `Vendido ${janelaDias}d`, value: fmtUnidades(totais.vendido) },
          { label: `Valor vendido ${janelaDias}d`, value: formatCurrencyInt(totais.receita), color: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Sem movimento', value: String(totais.semMov) },
        ]}
      />

      <div className="rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gradient-to-b dark:from-gray-900 dark:to-black">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-gray-200 px-5 py-3 dark:border-gray-700">
          <div className="relative min-w-[220px] max-w-md flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input type="text" placeholder="Buscar produto, Ref. ou cód. barras…" value={busca} onChange={(e) => setBusca(e.target.value)}
              className="h-9 w-full rounded-lg border border-gray-200 bg-gray-50 pl-9 pr-3 text-[13px] text-gray-900 placeholder:text-gray-400 focus:border-[#1e3a5f] focus:outline-none dark:border-gray-600 dark:bg-[#0f172a] dark:text-gray-100 dark:placeholder:text-gray-500" />
          </div>
          {/* Setor em pílulas (antes: caixa de seleção) */}
          <span className="inline-flex items-center gap-0.5 rounded-lg bg-gray-100 p-0.5 dark:bg-white/[0.05]" role="group" aria-label="Setor">
            {/* Combustível não tem controle de estoque por aqui: só loja (automotivos e conveniência). */}
            {([['', 'Todos'], ...(['automotivos', 'conveniencia'] as SetorEstoque[]).map((k) => [k, SETOR_ESTOQUE_LABEL[k]])] as [SetorEstoque | '', string][]).map(([k, rot]) => (
              <button key={k || 'todos'} type="button" onClick={() => setSetor(k)}
                className={cn('h-8 rounded-md px-2.5 text-[12px] font-semibold transition-colors', setor === k ? 'bg-white text-gray-900 shadow-sm dark:bg-teal-600 dark:text-white' : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white')}>{rot}</button>
            ))}
          </span>
          <SituacaoSelect valor={situacao} onChange={setSituacao} semValidade={!temValidade} />
          <AvisoFiltros qtd={fc.qtdAtivos} onLimpar={fc.limpar} />
          {filtrando && <button type="button" onClick={limparTudo} className="text-[12px] font-semibold text-[#2563eb] hover:underline dark:text-blue-300">Limpar tudo</button>}
          <button type="button" onClick={() => setRelatorioAberto(true)}
            className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 text-[12.5px] font-semibold text-teal-800 hover:bg-teal-100 dark:border-[#0d9488]/40 dark:bg-[#0d9488]/[0.10] dark:text-[#5eead4] dark:hover:bg-[#0d9488]/[0.18]">
            <FileBarChart className="h-4 w-4" /> Analisar estoque
          </button>
        </div>

        {/* Vencimento: o que precisa ir para a frente da prateleira (lotes do NotaOK). */}
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-5 py-2.5 dark:border-gray-700">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            <CalendarClock className="h-3.5 w-3.5" /> Vencimento <InfoHint text="Produtos cuja data de validade cai no prazo escolhido, do que vence primeiro ao último: é o que vai para a frente da prateleira. A data vem da conferência da nota no NotaOK (o ERP não manda a validade pela integração). Quanto de cada lote ainda está no estoque é estimado: o mais antigo vende primeiro. O valor é a custo." />
          </span>
          {carregandoValidade ? <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" /> : !temValidade ? (
            <span className="text-[12px] text-gray-500 dark:text-gray-400">Este posto ainda não tem data de validade informada. Ela entra quando a nota é conferida no NotaOK com a validade dos itens.</span>
          ) : (
            <>
              {FILTROS_VENCIMENTO.map(({ v, l }) => {
                const r = resumoVenc.get(v)!
                const ativo = venc === v
                const vermelho = v === 'vencidos'
                return (
                  <button key={String(v)} type="button" disabled={!ativo && r.produtos === 0} onClick={() => setVenc(ativo ? null : v)} aria-pressed={ativo}
                    className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors disabled:cursor-default disabled:opacity-45',
                      ativo
                        ? (vermelho ? 'border-red-500 bg-red-50 text-red-900 dark:border-red-400/70 dark:bg-red-400/[0.14] dark:text-red-100' : 'border-teal-500 bg-teal-50 text-teal-900 dark:border-teal-400/70 dark:bg-teal-400/[0.14] dark:text-teal-50')
                        : 'border-gray-200 text-gray-700 hover:border-teal-400 hover:text-gray-900 dark:border-[#2f3b4f] dark:text-gray-200 dark:hover:border-teal-400/60')}>
                    {l}
                    <span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', vermelho && r.produtos > 0 ? 'bg-red-100 text-red-800 dark:bg-red-500/25 dark:text-red-100' : 'bg-gray-100 dark:bg-white/[0.08]')}>{r.produtos}</span>
                  </button>
                )
              })}
              {venc != null && (() => {
                const r = resumoVenc.get(venc)!
                return (
                  <span className="ml-auto text-[12px] text-gray-600 dark:text-gray-300">
                    ~<b className="tabular-nums">{fmtUnidades(r.unidades)}</b> un. · <b className="tabular-nums">{formatCurrencyInt(r.valor)}</b> a custo {venc === 'vencidos' ? 'já vencido — tire da prateleira e confira' : 'para vender antes de vencer'}
                  </span>
                )
              })()}
            </>
          )}
        </div>

        {/* Sinais: cada botão filtra a tabela pelos produtos com aquele problema (análise na hora, sobre a lista atual). */}
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-5 py-2.5 dark:border-gray-700">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            <Lightbulb className="h-3.5 w-3.5" /> Sinais <InfoHint text="O Visor confere cada produto da lista (com o setor, a busca e a situação escolhidos) e conta quantos têm cada problema. Clique num sinal para ver só esses produtos, do maior valor em jogo para o menor, com o motivo embaixo do nome." />
          </span>
          {ORDEM_TIPOS.map((t) => {
            const n = porSinal.get(t)!.size
            const precisaCompras = t !== 'sem_estoque'
            const carregandoEste = precisaCompras && carregandoCompras
            const ativo = sinal === t
            return (
              <button key={t} type="button" disabled={!ativo && (n === 0 || carregandoEste)} onClick={() => setSinal(ativo ? null : t)} aria-pressed={ativo}
                className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors disabled:cursor-default disabled:opacity-45',
                  ativo ? 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-400/70 dark:bg-amber-400/[0.14] dark:text-amber-100'
                    : 'border-gray-200 text-gray-700 hover:border-amber-400 hover:text-gray-900 dark:border-[#2f3b4f] dark:text-gray-200 dark:hover:border-amber-400/60')}>
                {TIPOS[t].titulo}
                {carregandoEste ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', ativo ? 'bg-amber-200/70 text-amber-900 dark:bg-amber-400/25 dark:text-amber-50' : 'bg-gray-100 dark:bg-white/[0.08]')}>{n}</span>}
              </button>
            )
          })}
        </div>
        {sinal && (
          <div className="flex flex-wrap items-start gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-[12.5px] text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/[0.07] dark:text-amber-100">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1"><b className="font-semibold">{TIPOS[sinal].titulo}: {porSinal.get(sinal)!.size} {porSinal.get(sinal)!.size === 1 ? 'produto' : 'produtos'}.</b> O que fazer: {TIPOS[sinal].oQueFazer}</span>
            <button type="button" onClick={() => setSinal(null)} className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold hover:underline"><X className="h-3.5 w-3.5" /> Ver todos</button>
          </div>
        )}

        {selecionar && (marcados.size > 0 || pedidoOk || tarefaOk) && (
          <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 bg-teal-50/60 px-6 py-2.5 dark:border-gray-700 dark:bg-[#0d9488]/[0.08]">
            {marcados.size > 0 ? (
              <>
                <span className="text-[13px] text-gray-700 dark:text-[#e2e8f0]"><b className="font-semibold">{marcados.size} {marcados.size === 1 ? 'produto selecionado' : 'produtos selecionados'}</b></span>
                <button type="button" onClick={() => setMarcados(new Set(filtered.map((r) => r.produtoCodigo)))} className="text-[12px] font-semibold text-teal-700 hover:underline dark:text-[#5eead4]">Marcar os {filtered.length} da lista</button>
                <button type="button" onClick={() => setMarcados(new Set())} className="inline-flex items-center gap-1 text-[12px] text-gray-500 hover:text-gray-800 dark:text-[#94a3b8] dark:hover:text-white"><X className="h-3.5 w-3.5" /> Limpar</button>
                <span className="ml-auto" />
                {podeTarefa && (
                  <button type="button" onClick={() => { setTarefaOk(null); setPedidoOk(false); setTarefaDe(data.filter((r) => marcados.has(r.produtoCodigo))) }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-teal-600 px-3 text-[12.5px] font-semibold text-teal-700 hover:bg-teal-50 dark:border-[#2dd4bf]/60 dark:text-[#5eead4] dark:hover:bg-[#0d9488]/10">
                    <ClipboardPlus className="h-4 w-4" /> Criar tarefa para baixar o preço
                  </button>
                )}
                {podePedir && (
                  <button type="button" onClick={() => { setPedidoOk(false); setTarefaOk(null); setPedidoDe(data.filter((r) => marcados.has(r.produtoCodigo))) }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-600 px-3 text-[12.5px] font-semibold text-white hover:bg-teal-700">
                    <ShoppingCart className="h-4 w-4" /> Gerar pedido de compra
                  </button>
                )}
              </>
            ) : tarefaOk ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-800 dark:text-[#86c5aa]"><CheckCircle2 className="h-4 w-4" /> {tarefaOk}</span>
                <Link to="/gestao?tab=tarefas" className="ml-auto text-[12.5px] font-semibold text-teal-700 hover:underline dark:text-[#5eead4]">Ver em Tarefas</Link>
                <button type="button" onClick={() => setTarefaOk(null)} aria-label="Fechar aviso" className="rounded p-0.5 text-gray-500 hover:bg-black/5 dark:hover:bg-white/5"><X className="h-3.5 w-3.5" /></button>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-800 dark:text-[#86c5aa]"><CheckCircle2 className="h-4 w-4" /> Pedido criado. Ele está em Compras › Pedidos, aguardando liberação.</span>
                <Link to="/compras?tab=pedidos" className="ml-auto text-[12.5px] font-semibold text-teal-700 hover:underline dark:text-[#5eead4]">Ver o pedido</Link>
                <button type="button" onClick={() => setPedidoOk(false)} aria-label="Fechar aviso" className="rounded p-0.5 text-gray-500 hover:bg-black/5 dark:hover:bg-white/5"><X className="h-3.5 w-3.5" /></button>
              </>
            )}
          </div>
        )}

        <DataTable
          columns={columns}
          data={linhas}
          keyExtractor={(r) => r.produtoCodigo}
          filtroDe={(k) => (k in COLS ? fc.de(k) : null)}
          enableRowHighlight
          onRowClick={(r) => setAbertoCodigo(r.produtoCodigo)}
          groups={[
            { label: '', span: selecionar ? 3 : 2 },           // (caixinha) · Produto · Categoria
            { label: 'Estoque', span: temValidade ? 5 : 4 }, // Saldo · (Data de validade) · Custo últ. compra · Preço de venda · Valor
            { label: `Venda (${janelaDias}d)`, span: 5 },   // Vendido · Valor vendido · Média/dia · Giro · Última venda
          ]}
        />

        <div className="border-t border-gray-200 px-6 py-3 text-xs text-gray-400 dark:border-gray-700 dark:text-gray-500">
          Exibindo {filtered.length} de {data.length} produtos · clique num produto para o detalhe
        </div>
      </div>

      {relatorioAberto && (
        <RelatorioEstoqueModal open onClose={() => setRelatorioAberto(false)}
          relatorio={montarRelatorioEstoque({ produtos: data, setorDe, historico: historicoCompras, janelaDias })}
          posto={nomePosto} janelaDias={janelaDias} carregandoCompras={carregandoCompras}
          setorInicial={setor === 'automotivos' || setor === 'conveniencia' ? setor : null}
          onVerSinal={(t, st) => { setRelatorioAberto(false); setBusca(''); setSituacao('todos'); setSetor(st ?? ''); fc.limpar(); setSinal(t) }} />
      )}
      <ProdutoDetalheModal produto={aberto} janelaDias={janelaDias} coberturaDias={coberturaDias}
        validade={aberto ? validade.get(aberto.produtoCodigo) : undefined}
        compras={aberto && empresaUltima != null ? (historicoCompras.get(aberto.produtoCodigo) ?? []) : undefined} onClose={() => setAbertoCodigo(null)}
        onGerarPedido={podePedir && aberto ? () => { setAbertoCodigo(null); setPedidoOk(false); setPedidoDe([aberto]) } : undefined} />
      {podeTarefa && tarefaDe && tarefaDe.length > 0 && (
        <Suspense fallback={null}>
          <TarefaForm
            inicial={montarTarefaPreco({
              itens: tarefaDe,
              ultimaCompra: (c) => ultimaCompra.get(c)?.custo ?? null,
              empresaCodigo: empresaCodigo!,
              posto: nomePosto,
              setorNome: (() => { const ss = new Set(tarefaDe.map((r) => setorDe(r.produtoCodigo))); return ss.size === 1 ? SETOR_ESTOQUE_LABEL[[...ss][0]] : null })(),
            })}
            onClose={() => setTarefaDe(null)}
            onSalva={(t) => {
              setTarefaDe(null)
              setMarcados(new Set())
              setTarefaOk(t ? `Tarefa criada: ${t.titulo}` : 'Tarefa criada.')
              void qc.invalidateQueries({ queryKey: ['gestao-tarefas'] })
            }}
          />
        </Suspense>
      )}
      {podePedir && pedidoDe && pedidoDe.length > 0 && (
        <GerarPedidoEstoque empresaCodigo={empresaCodigo!} produtos={pedidoDe} coberturaDias={coberturaDias}
          onClose={() => setPedidoDe(null)}
          onSalvo={() => { setPedidoDe(null); setMarcados(new Set()); setPedidoOk(true) }} />
      )}
    </div>
  )
}

export default ProdutosEstoque
