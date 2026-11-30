import { supabase } from '@/lib/supabase'

/**
 * Lotes com validade vindos do NotaOK (o recebedor digita a validade de cada
 * item ao conferir a nota). Cada linha = uma entrada de um produto. Só leitura.
 * SQL: supabase/migrations/20261130000001_notaok_validades.sql.
 */
export interface LoteValidadeRow {
  nota_chave: string
  seq: number
  produto_codigo: number | null
  referencia: string | null
  codigo_barras: string | null
  descricao: string | null
  /** Quantidade da NOTA (pode estar em caixa). */
  quantidade: number | null
  validade: string
  entrada: string | null
}

export interface ValidadesResposta { lotes: LoteValidadeRow[]; semTabela: boolean }

/** Lotes do posto cuja validade não passou há mais de 90 dias. */
export const fetchValidades = async (redeId: string, empresaCodigo: number, desde: string): Promise<ValidadesResposta> => {
  if (!supabase) return { lotes: [], semTabela: false }
  const lotes: LoteValidadeRow[] = []
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await supabase.from('notaok_validades')
      .select('nota_chave, seq, produto_codigo, referencia, codigo_barras, descricao, quantidade, validade, entrada')
      .eq('rede_id', redeId).eq('empresa_codigo', empresaCodigo).gte('validade', desde)
      .order('nota_chave').order('seq').range(de, de + 999)
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') return { lotes: [], semTabela: true }
      throw new Error(error.message)
    }
    lotes.push(...((data ?? []) as LoteValidadeRow[]))
    if ((data ?? []).length < 1000) break
  }
  return { lotes, semTabela: false }
}
