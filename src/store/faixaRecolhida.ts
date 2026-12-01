import { useEffect } from 'react'
import { create } from 'zustand'
import useIsMobile from '@/hooks/useIsMobile'

const CHAVE = 'visor360.faixa_recolhida'

const ler = () => {
  try { return localStorage.getItem(CHAVE) === '1' } catch { return false }
}

interface FaixaRecolhidaState {
  recolhida: boolean
  /** Quantas faixas recolhíveis a tela aberta tem (0 = a setinha não aparece). */
  registradas: number
  alternar: () => void
  registrar: () => () => void
}

/**
 * Faixa do topo da tela (Janela de cálculo + resumo "Produtos do posto" etc.)
 * minimizada pela setinha do cabeçalho, como a setinha que recolhe a faixa de
 * botões do Office. Fica lembrado neste navegador.
 */
export const useFaixaRecolhida = create<FaixaRecolhidaState>((set) => ({
  recolhida: ler(),
  registradas: 0,
  alternar: () => set((s) => {
    const recolhida = !s.recolhida
    try { localStorage.setItem(CHAVE, recolhida ? '1' : '0') } catch { /* sem storage */ }
    return { recolhida }
  }),
  registrar: () => {
    set((s) => ({ registradas: s.registradas + 1 }))
    return () => set((s) => ({ registradas: Math.max(0, s.registradas - 1) }))
  },
}))

/**
 * Para os componentes da faixa: avisa o cabeçalho que existe algo para recolher
 * e devolve se devem sumir agora. No celular nunca somem (lá não há a setinha).
 */
export const useFaixaRecolhivel = (): boolean => {
  const isMobile = useIsMobile()
  const recolhida = useFaixaRecolhida((s) => s.recolhida)
  const registrar = useFaixaRecolhida((s) => s.registrar)
  useEffect(() => (isMobile ? undefined : registrar()), [isMobile, registrar])
  return recolhida && !isMobile
}
