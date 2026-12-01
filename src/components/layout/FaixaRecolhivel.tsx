import type { ReactNode } from 'react'
import CollapseTransition from '@/components/ui/CollapseTransition'
import { useFaixaRecolhivel } from '@/store/faixaRecolhida'

/**
 * Faixa de resumo do topo da tela (cartões de totais/KPIs acima da tabela).
 * A setinha do cabeçalho ("Minimizar menu") recolhe todas as faixas da tela de
 * uma vez, para a tabela ganhar espaço. No celular fica sempre aberta.
 */
const FaixaRecolhivel = ({ children, className }: { children: ReactNode; className?: string }) => {
  const recolhida = useFaixaRecolhivel()
  return <CollapseTransition open={!recolhida} className={className}>{children}</CollapseTransition>
}

export default FaixaRecolhivel
