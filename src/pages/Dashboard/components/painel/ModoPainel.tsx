import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Maximize2, Minimize2, X, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useFilterStore } from '@/store/filters'
import { useTenantStore } from '@/store/tenant'
import { formatCurrencyInt, formatCurrencyShort, formatLitersShort } from '@/lib/formatters'
import { projecaoSazonal, fimDoMesIso } from '@/lib/projection'
import { todayLocal } from '@/lib/period'
import useRedeSetores, { type RedeSetor, type RedeSetoresData, type SetorId } from '@/pages/Dashboard/hooks/useRedeSetores'
import useCentralSazonal from '@/pages/Dashboard/hooks/useCentralSazonal'
import useEvolucaoRede, { type PontoEvolucao } from '@/pages/Dashboard/hooks/useEvolucaoRede'

/**
 * Modo Painel da Central: a rede "de bater o olho", em tela cheia, para ficar
 * aberto num monitor. Forma e cor em vez de tabela; no máximo um número grande
 * por bloco, o valor exato aparece ao passar o mouse. Tudo vem dos MESMOS
 * hooks da Visão Geral (mesmas chaves do React Query → nenhuma consulta nova).
 * Sem base de comparação, a cor fica neutra (nunca verde/vermelho inventado).
 */

/* ── paleta própria do painel (escuro fixo, independe do tema do app) ── */
const C = {
  fundo: '#05080f',
  linha: 'rgba(148,163,184,0.12)',
  texto: '#e2e8f0',
  suave: '#7c8ba3',
  apagado: '#334155',
  sobe: '#2dd4bf',
  neutro: '#7dd3fc',
  desce: '#fb7185',
  laranja: '#fb923c',
  ambar: '#fbbf24',
}
const SETOR: Record<SetorId, { nome: string; cor: string }> = {
  combustivel: { nome: 'Combustível', cor: '#fb923c' },
  automotivos: { nome: 'Automotivos', cor: '#fbbf24' },
  conveniencia: { nome: 'Conveniência', cor: '#2dd4bf' },
}
const PRODUTO_CORES = ['#fb923c', '#fbbf24', '#2dd4bf', '#38bdf8', '#a78bfa', '#f472b6', '#94a3b8']
const REFRESH_MS = 5 * 60_000

const variacao = (atual: number, antes: number): number | null => (antes > 0 ? ((atual - antes) / antes) * 100 : null)
const corVar = (v: number | null) => (v == null ? C.apagado : v > 2 ? C.sobe : v < -2 ? C.desce : C.neutro)
const pctTxt = (v: number | null) => (v == null ? 'sem base de comparação' : `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`)
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const horaAgora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const polar = (cx: number, cy: number, r: number, ang: number) => [cx + r * Math.cos(ang), cy + r * Math.sin(ang)] as const
const arco = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const [x0, y0] = polar(cx, cy, r, a0)
  const [x1, y1] = polar(cx, cy, r, a1)
  return `M${x0},${y0} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1},${y1}`
}

/* ── moldura de cada bloco ── */
const Bloco = ({ titulo, leitura, children, className }: { titulo: string; leitura?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cn('painel-bloco relative flex min-h-0 min-w-0 flex-col rounded-2xl border p-4', className)}
    style={{ borderColor: C.linha, background: 'linear-gradient(180deg, rgba(30,41,59,0.38), rgba(15,23,42,0.18))' }}>
    <header className="mb-2 flex min-h-[20px] items-baseline justify-between gap-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.suave }}>{titulo}</h3>
      <span className="truncate text-right text-[12px] tabular-nums" style={{ color: C.texto }}>{leitura}</span>
    </header>
    <div className="relative min-h-0 flex-1">{children}</div>
  </section>
)

/* ── medidor: variação do lucro bruto vs comparação ── */
const Medidor = ({ v }: { v: number | null }) => {
  const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2
  const lim = 30
  const t = v == null ? 0.5 : (Math.max(-lim, Math.min(lim, v)) + lim) / (2 * lim)
  const ang = a0 + (a1 - a0) * t
  const [px, py] = polar(100, 100, 70, ang)
  const cor = corVar(v)
  return (
    <svg viewBox="0 0 200 170" className="h-full w-full">
      <defs>
        <linearGradient id="pn-gauge" x1="0" x2="1">
          <stop offset="0%" stopColor={C.desce} /><stop offset="50%" stopColor={C.neutro} /><stop offset="100%" stopColor={C.sobe} />
        </linearGradient>
      </defs>
      <path d={arco(100, 100, 80, a0, a1)} fill="none" stroke="rgba(148,163,184,0.10)" strokeWidth={14} strokeLinecap="round" />
      <path d={arco(100, 100, 80, a0, a1)} fill="none" stroke="url(#pn-gauge)" strokeWidth={14} strokeLinecap="round" opacity={v == null ? 0.18 : 0.85} className="pn-desenha" pathLength={1} />
      {Array.from({ length: 13 }).map((_, i) => {
        const a = a0 + ((a1 - a0) * i) / 12
        const [x0, y0] = polar(100, 100, 62, a), [x1, y1] = polar(100, 100, i % 6 === 0 ? 54 : 58, a)
        return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke="rgba(148,163,184,0.35)" strokeWidth={1} />
      })}
      {v != null && (
        <g className="pn-ponteiro" style={{ transformOrigin: '100px 100px' }}>
          <line x1={100} y1={100} x2={px} y2={py} stroke={cor} strokeWidth={3} strokeLinecap="round" />
          <circle cx={px} cy={py} r={5} fill={cor} style={{ filter: `drop-shadow(0 0 6px ${cor})` }} />
        </g>
      )}
      <circle cx={100} cy={100} r={7} fill={C.fundo} stroke={cor} strokeWidth={2} />
    </svg>
  )
}

/* ── anel (donut) com fatias ── */
const Anel = ({ fatias, foco, onFoco, centro }: { fatias: { id: string; valor: number; cor: string }[]; foco: string | null; onFoco: (id: string | null) => void; centro?: ReactNode }) => {
  const total = fatias.reduce((a, f) => a + Math.max(0, f.valor), 0)
  let acc = -Math.PI / 2
  return (
    <div className="relative h-full w-full">
      <svg viewBox="0 0 200 200" className="h-full w-full">
        <circle cx={100} cy={100} r={72} fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth={22} />
        {total > 0 && fatias.map((f) => {
          const ang = (Math.max(0, f.valor) / total) * Math.PI * 2
          const ini = acc + 0.025, fim = acc + ang - 0.025
          acc += ang
          if (fim <= ini) return null
          const ativo = foco == null || foco === f.id
          return (
            <path key={f.id} d={arco(100, 100, 72, ini, fim)} fill="none" stroke={f.cor} strokeWidth={foco === f.id ? 28 : 22}
              opacity={ativo ? 0.95 : 0.25} className="pn-desenha cursor-pointer transition-all duration-200" pathLength={1}
              onMouseEnter={() => onFoco(f.id)} onMouseLeave={() => onFoco(null)} />
          )
        })}
      </svg>
      {centro && <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center">{centro}</div>}
    </div>
  )
}

/* ── anel de progresso (setor vs comparação) ── */
const Progresso = ({ v, cor, nome, foco, onFoco }: { v: number | null; cor: string; nome: string; foco: boolean; onFoco: (on: boolean) => void }) => {
  const frac = v == null ? 0 : Math.max(0.04, Math.min(1, (v + 30) / 60))
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2" onMouseEnter={() => onFoco(true)} onMouseLeave={() => onFoco(false)}>
      <svg viewBox="0 0 100 100" className="aspect-square w-full max-w-[120px]">
        <circle cx={50} cy={50} r={38} fill="none" stroke="rgba(148,163,184,0.10)" strokeWidth={8} />
        <circle cx={50} cy={50} r={38} fill="none" stroke={v == null ? C.apagado : corVar(v)} strokeWidth={8} strokeLinecap="round"
          pathLength={1} strokeDasharray={`${frac} 1`} transform="rotate(-90 50 50)" className="pn-anel" style={{ filter: foco ? `drop-shadow(0 0 6px ${corVar(v)})` : undefined }} />
        <circle cx={50} cy={50} r={22} fill={cor} opacity={0.14} />
        <circle cx={50} cy={50} r={6} fill={cor} />
      </svg>
      <span className="text-[11.5px] font-medium" style={{ color: foco ? C.texto : C.suave }}>{nome}</span>
    </div>
  )
}

/* ── área suave (12 meses) ── */
const Area = ({ serie, foco, onFoco }: { serie: { rotulo: string; v: number; parcial: boolean }[]; foco: number | null; onFoco: (i: number | null) => void }) => {
  if (serie.length < 2) return <div className="flex h-full items-center justify-center text-[12px]" style={{ color: C.suave }}>Sem histórico suficiente</div>
  const W = 400, H = 150, vs = serie.map((p) => p.v), max = Math.max(...vs), piso = Math.min(...vs) * 0.8, faixa = max - piso || 1
  const pts = serie.map((p, i) => [(i / (serie.length - 1)) * W, H - 14 - ((p.v - piso) / faixa) * (H - 30)] as const)
  // curva suave (Catmull-Rom → Bézier)
  const d = pts.reduce((s, [x, y], i, a) => {
    if (i === 0) return `M${x},${y}`
    const [x0, y0] = a[Math.max(0, i - 2)], [x1, y1] = a[i - 1], [x3, y3] = a[Math.min(a.length - 1, i + 1)]
    return `${s} C${x1 + (x - x0) / 6},${y1 + (y - y0) / 6} ${x - (x3 - x1) / 6},${y - (y3 - y1) / 6} ${x},${y}`
  }, '')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full" onMouseLeave={() => onFoco(null)}>
      <defs>
        <linearGradient id="pn-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={C.laranja} stopOpacity={0.45} /><stop offset="100%" stopColor={C.laranja} stopOpacity={0} />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="rgba(148,163,184,0.07)" />)}
      <path d={`${d} L${W},${H} L0,${H} Z`} fill="url(#pn-area)" className="pn-sobe" />
      <path d={d} fill="none" stroke={C.laranja} strokeWidth={2.2} vectorEffect="non-scaling-stroke" className="pn-sobe" />
      {pts.map(([x, y], i) => (
        <g key={i}>
          <rect x={x - W / serie.length / 2} y={0} width={W / serie.length} height={H} fill="transparent" onMouseEnter={() => onFoco(i)} />
          {(foco === i || i === pts.length - 1) && <circle cx={x} cy={y} r={4} fill={serie[i].parcial ? C.fundo : C.laranja} stroke={C.laranja} strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        </g>
      ))}
    </svg>
  )
}

/* ── colunas (postos ou dias) ── */
const Colunas = ({ itens, foco, onFoco, rotulos }: { itens: { id: string; v: number; cor: string; fraco?: boolean; rotulo?: string }[]; foco: string | null; onFoco: (id: string | null) => void; rotulos?: boolean }) => {
  const max = Math.max(1, ...itens.map((i) => i.v))
  return (
    <div className="flex h-full w-full items-end gap-[3px]" onMouseLeave={() => onFoco(null)}>
      {itens.map((it, i) => (
        <div key={it.id} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" onMouseEnter={() => onFoco(it.id)}>
          <div className="pn-coluna w-full max-w-[46px] rounded-t-md transition-[opacity,filter] duration-200"
            style={{
              height: `${Math.max(2, (it.v / max) * 100)}%`,
              background: `linear-gradient(180deg, ${it.cor}, ${it.cor}55)`,
              opacity: foco == null || foco === it.id ? (it.fraco ? 0.45 : 0.95) : 0.25,
              filter: foco === it.id ? `drop-shadow(0 0 8px ${it.cor}88)` : undefined,
              animationDelay: `${i * 25}ms`,
            }} />
          {rotulos && <span className="w-full truncate text-center text-[10px]" style={{ color: foco === it.id ? C.texto : C.suave }}>{it.rotulo}</span>}
        </div>
      ))}
    </div>
  )
}

/* ── o painel ── */
interface PainelDados {
  rede: RedeSetoresData
  evo: { pontos: PontoEvolucao[] }
  nomeRede: string
  dataInicial: string
  dataFinal: string
  /** Lucro bruto previsto para o fim do mês (só no mês corrente). */
  projecaoDe: (setores: RedeSetor[]) => number | null
  onAtualizar: () => Promise<unknown>
  onFechar: () => void
}

/** Parte visual, só props (testável sem rede). */
export const PainelVisual = ({ rede, evo, nomeRede, dataInicial, dataFinal, projecaoDe, onAtualizar, onFechar }: PainelDados) => {
  const [hora, setHora] = useState(horaAgora)
  const [atualizado, setAtualizado] = useState(horaAgora)
  const [cheia, setCheia] = useState(false)
  const [focoPosto, setFocoPosto] = useState<string | null>(null)
  const [focoDia, setFocoDia] = useState<string | null>(null)
  const [focoSetor, setFocoSetor] = useState<string | null>(null)
  const [focoProd, setFocoProd] = useState<string | null>(null)
  const [focoMes, setFocoMes] = useState<number | null>(null)
  const [focoRing, setFocoRing] = useState<SetorId | null>(null)

  // relógio + atualização sozinha
  useEffect(() => {
    const t = setInterval(() => setHora(horaAgora()), 15_000)
    const r = setInterval(() => { void onAtualizar().then(() => setAtualizado(horaAgora())) }, REFRESH_MS)
    return () => { clearInterval(t); clearInterval(r) }
  }, [onAtualizar])
  // Esc fecha; tela cheia acompanha o navegador
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) onFechar() }
    const f = () => setCheia(!!document.fullscreenElement)
    window.addEventListener('keydown', k)
    document.addEventListener('fullscreenchange', f)
    return () => { window.removeEventListener('keydown', k); document.removeEventListener('fullscreenchange', f) }
  }, [onFechar])
  const alternarCheia = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.() }
  const fechar = () => { if (document.fullscreenElement) void document.exitFullscreen(); onFechar() }

  const setores: RedeSetor[] = [rede.combustivel, rede.automotivos, rede.conveniencia]
  const vGlobal = variacao(rede.global.lucroBruto, rede.global.lucroBrutoAnoAnterior)
  const cmp = rede.comparisonMode === 'prevYear' ? 'ano anterior' : 'mês anterior'

  const hoje = todayLocal()
  const projecao = projecaoDe(setores)

  // postos: lucro bruto dos 3 setores, cor pela variação
  const postos = useMemo(() => {
    const m = new Map<number, { nome: string; lb: number; antes: number }>()
    for (const s of setores) for (const p of s.postos) {
      const e = m.get(p.empresaCodigo) ?? { nome: p.posto, lb: 0, antes: 0 }
      e.lb += p.lucroBruto; e.antes += p.lucroBrutoAnoAnterior
      m.set(p.empresaCodigo, e)
    }
    return [...m.entries()].map(([c, p]) => ({ id: String(c), ...p, v: variacao(p.lb, p.antes) })).filter((p) => p.lb > 0).sort((a, b) => b.lb - a.lb)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rede])
  const postoFoco = postos.find((p) => p.id === focoPosto)

  // combustível por produto (litros)
  const produtos = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of rede.combustivel.postos) for (const pr of p.produtos) m.set(pr.produto, (m.get(pr.produto) ?? 0) + pr.qtd)
    const lista = [...m.entries()].sort((a, b) => b[1] - a[1])
    const top = lista.slice(0, 6), resto = lista.slice(6).reduce((a, [, v]) => a + v, 0)
    return [...top, ...(resto > 0 ? [['Outros', resto] as [string, number]] : [])].map(([nome, v], i) => ({ id: nome, valor: v, cor: PRODUTO_CORES[i % PRODUTO_CORES.length] }))
  }, [rede.combustivel])
  const prodFoco = produtos.find((p) => p.id === focoProd)
  const litrosTotal = produtos.reduce((a, p) => a + p.valor, 0)

  const fatiasSetor = setores.map((s) => ({ id: s.id, valor: s.lucroBruto, cor: SETOR[s.id].cor }))
  const setorFoco = setores.find((s) => s.id === focoSetor)

  const dias = rede.dailyLB.map((d) => {
    const dow = new Date(`${d.data}T12:00:00`).getDay()
    return { id: d.data, v: Math.max(0, d.lb), cor: d.data === hoje ? C.ambar : dow === 0 || dow === 6 ? '#38bdf8' : C.laranja, fraco: d.data === hoje }
  })
  const diaFoco = rede.dailyLB.find((d) => d.data === focoDia)

  const meses = evo.pontos.map((p) => ({ rotulo: p.rotulo, v: Math.max(0, p.lucroBruto), parcial: p.parcial }))
  const mesFoco = focoMes != null ? evo.pontos[focoMes] : evo.pontos[evo.pontos.length - 1]

  // alertas: só fatos do próprio painel, sem inventar
  const alertas = useMemo(() => {
    const out: { cor: string; texto: string }[] = []
    const caindo = postos.filter((p) => p.v != null && p.v < -10).sort((a, b) => a.v! - b.v!).slice(0, 2)
    for (const p of caindo) out.push({ cor: C.desce, texto: `${p.nome}: lucro bruto ${pctTxt(p.v)} vs ${cmp}` })
    for (const s of setores) {
      const v = variacao(s.lucroBruto, s.lucroBrutoAnoAnterior)
      if (v != null && v < -10 && out.length < 3) out.push({ cor: C.desce, texto: `${SETOR[s.id].nome} da rede ${pctTxt(v)} vs ${cmp}` })
    }
    const melhor = postos.filter((p) => p.v != null && p.v > 10).sort((a, b) => b.v! - a.v!)[0]
    if (melhor && out.length < 3) out.push({ cor: C.sobe, texto: `${melhor.nome} em alta: ${pctTxt(melhor.v)} vs ${cmp}` })
    return out
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postos, rede, cmp])

  const carregando = rede.isLoading

  return (
    <div className="painel-rede fixed inset-0 z-[200] flex flex-col overflow-hidden" style={{ background: C.fundo, color: C.texto, fontFamily: 'Inter, system-ui, sans-serif' }} role="dialog" aria-label="Painel da rede">
      <style>{`
        .painel-rede::before{content:'';position:absolute;inset:0;pointer-events:none;
          background:radial-gradient(60% 50% at 12% 0%,rgba(251,146,60,.10),transparent 60%),radial-gradient(50% 45% at 95% 100%,rgba(45,212,191,.08),transparent 60%)}
        .pn-desenha{stroke-dasharray:1;stroke-dashoffset:1;animation:pnDesenha 1.4s cubic-bezier(.4,0,.2,1) forwards}
        .pn-sobe{opacity:0;animation:pnFade 1.2s .4s ease forwards}
        .pn-coluna{transform-origin:bottom;animation:pnCresce .8s cubic-bezier(.2,.8,.2,1) both}
        .pn-ponteiro{animation:pnGira 1.4s cubic-bezier(.3,1.3,.5,1) both}
        .pn-anel{transition:stroke-dasharray .8s ease}
        @keyframes pnDesenha{to{stroke-dashoffset:0}}
        @keyframes pnFade{to{opacity:1}}
        @keyframes pnCresce{from{transform:scaleY(0)}to{transform:scaleY(1)}}
        @keyframes pnGira{from{transform:rotate(-140deg);opacity:0}to{transform:rotate(0);opacity:1}}
        @keyframes pnPulso{0%,100%{opacity:1}50%{opacity:.35}}
        @media (prefers-reduced-motion: reduce){.pn-desenha,.pn-sobe,.pn-coluna,.pn-ponteiro{animation:none;stroke-dashoffset:0;opacity:1}}
      `}</style>

      {/* topo */}
      <header className="relative flex items-center gap-4 border-b px-6 py-3" style={{ borderColor: C.linha }}>
        <span className="h-2 w-2 rounded-full" style={{ background: carregando ? C.ambar : C.sobe, animation: 'pnPulso 2.4s ease-in-out infinite' }} />
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-semibold tracking-tight">{nomeRede}</h2>
          <p className="text-[11.5px]" style={{ color: C.suave }}>
            Painel da rede · {ddmm(dataInicial)} a {ddmm(dataFinal)} · comparado ao {cmp}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-4">
          <span className="text-right leading-tight">
            <span className="block text-[22px] font-light tabular-nums">{hora}</span>
            <span className="inline-flex items-center gap-1 text-[10.5px]" style={{ color: C.suave }}><RefreshCw className="h-3 w-3" /> atualizado às {atualizado}</span>
          </span>
          <button type="button" onClick={alternarCheia} className="rounded-lg border p-2 transition-colors hover:bg-white/5" style={{ borderColor: C.linha }} aria-label={cheia ? 'Sair da tela cheia' : 'Tela cheia'}>
            {cheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button type="button" onClick={fechar} className="rounded-lg border p-2 transition-colors hover:bg-white/5" style={{ borderColor: C.linha }} aria-label="Fechar o painel">
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {carregando ? (
        <div className="flex flex-1 items-center justify-center gap-3 text-[13px]" style={{ color: C.suave }}>
          <span className="h-2 w-2 rounded-full" style={{ background: C.laranja, animation: 'pnPulso 1.2s ease-in-out infinite' }} /> Montando o painel da rede…
        </div>
      ) : (
        <main className="relative grid min-h-0 flex-1 grid-cols-12 grid-rows-[1.15fr_1fr_0.9fr] gap-3 p-4">
          {/* 1. medidor */}
          <Bloco titulo="Lucro bruto da rede" leitura={<span style={{ color: corVar(vGlobal) }}>{pctTxt(vGlobal)}</span>} className="col-span-4">
            <div className="absolute inset-0 flex flex-col items-center">
              <div className="min-h-0 w-full flex-1"><Medidor v={vGlobal} /></div>
              <div className="-mt-1 pb-1 text-center">
                <div className="text-[34px] font-semibold leading-none tracking-tight tabular-nums">{formatCurrencyShort(rede.global.lucroBruto)}</div>
                <div className="mt-1 text-[11.5px]" style={{ color: C.suave }}>
                  {projecao != null && projecao > 0 ? <>caminhando para <b style={{ color: C.texto }}>{formatCurrencyShort(projecao)}</b> no mês</> : 'no período'}
                </div>
              </div>
            </div>
          </Bloco>

          {/* 2. postos */}
          <Bloco titulo="Postos · lucro bruto" className="col-span-8"
            leitura={postoFoco ? <>{postoFoco.nome} · <b>{formatCurrencyInt(postoFoco.lb)}</b> · <span style={{ color: corVar(postoFoco.v) }}>{pctTxt(postoFoco.v)}</span></> : <span style={{ color: C.suave }}>cor = alta, estável ou queda vs {cmp}</span>}>
            <Colunas itens={postos.map((p) => ({ id: p.id, v: p.lb, cor: corVar(p.v), rotulo: p.nome }))} foco={focoPosto} onFoco={setFocoPosto} rotulos />
          </Bloco>

          {/* 3. setores */}
          <Bloco titulo="De onde vem o lucro" className="col-span-3"
            leitura={setorFoco ? <>{SETOR[setorFoco.id].nome} · <b>{formatCurrencyInt(setorFoco.lucroBruto)}</b></> : null}>
            <Anel fatias={fatiasSetor} foco={focoSetor} onFoco={setFocoSetor}
              centro={<div className="text-[11px] leading-tight" style={{ color: C.suave }}>{setores.map((s) => <div key={s.id} className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full" style={{ background: SETOR[s.id].cor }} />{SETOR[s.id].nome}</div>)}</div>} />
          </Bloco>

          {/* 4. combustível por produto */}
          <Bloco titulo="Litros por produto" className="col-span-3"
            leitura={prodFoco ? <>{prodFoco.id} · <b>{litrosTotal > 0 ? Math.round((prodFoco.valor / litrosTotal) * 100) : 0}%</b></> : null}>
            <Anel fatias={produtos} foco={focoProd} onFoco={setFocoProd}
              centro={<div><div className="text-[18px] font-semibold tabular-nums">{formatLitersShort(prodFoco?.valor ?? litrosTotal)}</div><div className="text-[10.5px]" style={{ color: C.suave }}>{prodFoco ? 'deste produto' : 'no período'}</div></div>} />
          </Bloco>

          {/* 5. 12 meses */}
          <Bloco titulo="Lucro bruto · 12 meses" className="col-span-6"
            leitura={mesFoco ? <>{mesFoco.rotulo} · <b>{formatCurrencyInt(mesFoco.lucroBruto)}</b>{mesFoco.parcial ? <span style={{ color: C.suave }}> (em andamento)</span> : null}</> : null}>
            <Area serie={meses} foco={focoMes} onFoco={setFocoMes} />
          </Bloco>

          {/* 6. dia a dia */}
          <Bloco titulo="Dia a dia · lucro bruto" className="col-span-8"
            leitura={diaFoco ? <>{ddmm(diaFoco.data)} · <b>{formatCurrencyInt(diaFoco.lb)}</b>{diaFoco.data === hoje ? <span style={{ color: C.suave }}> (hoje, parcial)</span> : null}</> : <span style={{ color: C.suave }}>azul = fim de semana</span>}>
            <Colunas itens={dias} foco={focoDia} onFoco={setFocoDia} />
          </Bloco>

          {/* 7. setores vs comparação */}
          <Bloco titulo={`Setores vs ${cmp}`} className="col-span-4"
            leitura={focoRing ? (() => { const s = setores.find((x) => x.id === focoRing)!; const v = variacao(s.lucroBruto, s.lucroBrutoAnoAnterior); return <><span>{SETOR[s.id].nome}</span> · <b style={{ color: corVar(v) }}>{pctTxt(v)}</b></> })() : null}>
            <div className="flex h-full items-center gap-3">
              {setores.map((s) => (
                <Progresso key={s.id} v={variacao(s.lucroBruto, s.lucroBrutoAnoAnterior)} cor={SETOR[s.id].cor} nome={SETOR[s.id].nome}
                  foco={focoRing === s.id} onFoco={(on) => setFocoRing(on ? s.id : null)} />
              ))}
            </div>
          </Bloco>
        </main>
      )}

      {/* faixa de alertas */}
      {!carregando && (
        <footer className="relative flex min-h-[44px] items-center gap-6 overflow-hidden border-t px-6 text-[12.5px]" style={{ borderColor: C.linha }}>
          {alertas.length === 0
            ? <span style={{ color: C.suave }}>Nenhum posto ou setor com variação forte vs o {cmp}.</span>
            : alertas.map((a, i) => (
              <span key={i} className="inline-flex min-w-0 items-center gap-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: a.cor, boxShadow: `0 0 8px ${a.cor}` }} />
                <span className="truncate">{a.texto}</span>
              </span>
            ))}
        </footer>
      )}
    </div>
  )
}

/** Liga o painel aos dados da Central (mesmos hooks da Visão Geral). */
const PainelConteudo = ({ onFechar }: { onFechar: () => void }) => {
  const rede = useRedeSetores()
  const sazonal = useCentralSazonal()
  const evo = useEvolucaoRede('mes')
  const nomeRede = useTenantStore((s) => s.rede?.nome ?? 'Rede')
  const { dataInicial, dataFinal } = useFilterStore()
  const qc = useQueryClient()
  // Projeção do mês (só quando o filtro é o mês corrente): mesmo método da Central.
  const projecaoDe = (setores: RedeSetor[]) => {
    const hoje = todayLocal()
    if (dataInicial.slice(0, 7) !== hoje.slice(0, 7) || sazonal.isLoading) return null
    return setores.reduce((a, s) => a + projecaoSazonal({
      dailySeries: s.daily.map((d) => ({ data: d.data, value: d.lucroBruto })),
      today: hoje, dataFinal: fimDoMesIso(dataInicial), indices: sazonal.indice(s.id, 'lucro'),
    }).esperado, 0)
  }
  const onAtualizar = useMemo(() => () => qc.refetchQueries({ type: 'active' }), [qc])
  return <PainelVisual rede={rede} evo={evo} nomeRede={nomeRede} dataInicial={dataInicial} dataFinal={dataFinal} projecaoDe={projecaoDe} onAtualizar={onAtualizar} onFechar={onFechar} />
}

const ModoPainel = ({ onFechar }: { onFechar: () => void }) => createPortal(<PainelConteudo onFechar={onFechar} />, document.body)

export default ModoPainel
