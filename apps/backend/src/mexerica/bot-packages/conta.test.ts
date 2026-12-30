import { describe, expect, test } from 'bun:test'

import { conferirConta } from './conta'
import { installPackage } from './install'
import { fakePackageDeps, OWNER, packageArchive } from './test-support'
import { botPackageToolModule } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const periodo = '2026-12'
const antes = {
  receitaBruta: 100000,
  deducoes: 10000,
  custos: 30000,
  despesas: 15000,
  resultadoFinanceiro: -2000,
  outrosResultados: 0,
  irpjCsll: 3000,
}
const marketplace = {
  tipo: 'marketplace',
  saldoInicial: 2000,
  vendas: 100000,
  comissoes: 15000,
  outrasTaxas: 1000,
  estornos: 5000,
  ajustes: 0,
  saldoFinal: 3000,
  repasseBanco: 78000,
}
const tributo = { tipo: 'tributo', devido: 10000, declarado: 9000, pago: 8000 }
const check = (dados: object) => conferirConta({ periodo, dados }).structuredContent

describe('conferir_conta', () => {
  test('compares complete accrual statements, including a loss after corrections', () => {
    const depois = { ...antes, custos: 71001 }

    expect(check({ tipo: 'dre', antes, depois })).toMatchObject({
      periodo,
      unidade: 'centavos',
      antes: {
        receitaLiquida: 90000,
        lucroBruto: 60000,
        resultadoOperacional: 45000,
        resultadoAntesIrpjCsll: 43000,
        resultadoLiquido: 40000,
      },
      depois: { resultadoLiquido: -1001 },
      variacaoResultadoLiquido: -41001,
    })
    expect(check({ tipo: 'dre', antes })).not.toHaveProperty('depois')
  })

  test('reconciles the bank transfer against fees, refunds and both outstanding balances', () => {
    expect(check(marketplace)).toMatchObject({
      movimentoLiquido: 79000,
      repasseEsperado: 78000,
      bancoMenosEsperado: 0,
    })
    expect(check({ ...marketplace, ajustes: -100, repasseBanco: 77899 })).toMatchObject({
      repasseEsperado: 77900,
      bancoMenosEsperado: -1,
    })
  })

  test('compares principal only, keeping overpayments distinct from declaration differences', () => {
    expect(check({ ...tributo, pago: 10001 })).toMatchObject({
      declaradoMenosDevido: -1000,
      pagoMenosDevido: 1,
      pagoMenosDeclarado: 1001,
    })
  })

  test('rejects incomplete, mixed, extraneous and unsafe input without echoing it', () => {
    for (const args of [
      { periodo: '2026-13', dados: tributo },
      { dados: marketplace },
      { periodo, dados: tributo, cnpj: 'private' },
      { periodo, dados: { ...tributo, pago: null } },
      { periodo, dados: { ...tributo, pago: 'private' } },
      { periodo, dados: { ...tributo, pago: -1 } },
      { periodo, dados: { ...marketplace, saldoInicial: undefined } },
      { periodo, dados: { ...marketplace, vendas: 10.01 } },
      { periodo, dados: { ...marketplace, ajustes: Number.MAX_SAFE_INTEGER } },
      { periodo, dados: { tipo: 'dre', antes: { ...antes, repasseBanco: 1 } } },
      { periodo, dados: { tipo: 'dre', antes, depois: { despesas: 500 } } },
    ]) {
      const result = conferirConta(args)

      expect(result.isError).toBe(true)
      expect(JSON.stringify(result)).not.toContain('private')
    }
  })

  test('only the Conta package and its tasks have this tool alongside read_bot_package', async () => {
    const deps = fakePackageDeps()
    const archive = packageArchive()
    const ctx = { sessionId: 'bot-a', teamId: 'team-a', userId: 'ana' } as PreviewToolContext

    await installPackage({ ...OWNER, botId: 'bot-b' }, archive, deps)
    const source = {
      application: 'mexerica-package' as const,
      packageId: 'contabilidade-brasil',
      version: '1.0.0',
    }

    await installPackage(OWNER, { ...archive, manifest: { ...archive.manifest, source } }, deps)
    for (const sessionId of ['bot-a', 'task-of-bot-a']) {
      const current = { ...ctx, sessionId }
      const module = await botPackageToolModule(current, deps)

      expect(module.definitions).toMatchObject([
        { name: 'read_bot_package' },
        { name: 'conferir_conta' },
      ])
      const result = await module.handlers(current).conferir_conta?.({ periodo, dados: tributo })

      expect(result?.structuredContent).toMatchObject({ pagoMenosDevido: -2000 })
    }
    for (const current of [
      { ...ctx, sessionId: 'bot-b' },
      { ...ctx, teamId: 'team-b' },
    ]) {
      const module = await botPackageToolModule(current, deps)

      expect(module.handlers(current)).not.toHaveProperty('conferir_conta')
      expect(JSON.stringify(module.definitions)).not.toContain('conferir_conta')
    }
    expect(deps.reads()).toBe(0)
  })
})
