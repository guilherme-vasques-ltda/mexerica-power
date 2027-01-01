import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

// The longest calculation compares two statements of seven amounts each.
const limit = Math.floor(Number.MAX_SAFE_INTEGER / 14)
const signed = z.int().min(-limit).max(limit)
const amount = signed.nonnegative()
const statement = z.strictObject({
  receitaBruta: amount,
  deducoes: amount,
  custos: amount,
  despesas: amount,
  resultadoFinanceiro: signed,
  outrosResultados: signed,
  irpjCsll: amount,
})
const input = z.strictObject({
  periodo: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/u),
  dados: z.discriminatedUnion('tipo', [
    z.strictObject({ tipo: z.literal('dre'), antes: statement, depois: statement.optional() }),
    z.strictObject({
      tipo: z.literal('marketplace'),
      saldoInicial: signed,
      vendas: amount,
      comissoes: amount,
      outrasTaxas: amount,
      estornos: amount,
      ajustes: signed,
      saldoFinal: signed,
      repasseBanco: signed,
    }),
    z.strictObject({
      tipo: z.literal('tributo'),
      devido: amount,
      declarado: amount,
      pago: amount,
    }),
  ]),
})

export const CONFERIR_CONTA = {
  name: 'conferir_conta',
  description: `Check arithmetic for one month (YYYY-MM) and company, in whole BRL cents. No IDs. Zero only when confirmed. No tax rules are applied.
- dre: accrual income statement before and optionally after corrections for that month. Enter deductions, costs, operating expenses and IRPJ/CSLL as positive amounts, financial and other results signed. Count each expense once.
- marketplace: reconcile the platform ledger to net bank transfers. Include opening and closing amounts still owed by the platform. Enter gross sales, commissions, other fees and refunds as positive amounts, other adjustments signed.
- tributo: compare principal due, declared and paid for one tax and assessment period. Exclude penalties and interest.`,
  inputSchema: toolInputJsonSchema(input),
}

function income(row: z.infer<typeof statement>) {
  const receitaLiquida = row.receitaBruta - row.deducoes
  const lucroBruto = receitaLiquida - row.custos
  const resultadoOperacional = lucroBruto - row.despesas
  const resultadoAntesIrpjCsll =
    resultadoOperacional + row.resultadoFinanceiro + row.outrosResultados

  return {
    receitaLiquida,
    lucroBruto,
    resultadoOperacional,
    resultadoAntesIrpjCsll,
    resultadoLiquido: resultadoAntesIrpjCsll - row.irpjCsll,
  }
}

function calculate(data: z.infer<typeof input>['dados']) {
  switch (data.tipo) {
    case 'dre': {
      const antes = income(data.antes)

      if (!data.depois) return { antes }
      const depois = income(data.depois)

      return {
        antes,
        depois,
        variacaoResultadoLiquido: depois.resultadoLiquido - antes.resultadoLiquido,
      }
    }
    case 'marketplace': {
      const movimentoLiquido =
        data.vendas - data.comissoes - data.outrasTaxas - data.estornos + data.ajustes
      const repasseEsperado = data.saldoInicial + movimentoLiquido - data.saldoFinal

      return {
        movimentoLiquido,
        repasseEsperado,
        bancoMenosEsperado: data.repasseBanco - repasseEsperado,
      }
    }
    case 'tributo':
      return {
        declaradoMenosDevido: data.declarado - data.devido,
        pagoMenosDevido: data.pago - data.devido,
        pagoMenosDeclarado: data.pago - data.declarado,
      }
  }
}

export function conferirConta(args: Record<string, unknown>) {
  const parsed = input.safeParse(args)

  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.')).filter(Boolean)

    return toolError(
      `invalid_conta_input: check ${fields.join(', ') || 'schema'}. Never guess missing amounts.`,
    )
  }
  const { periodo, dados } = parsed.data

  return toolResult({ periodo, tipo: dados.tipo, unidade: 'centavos', ...calculate(dados) })
}
