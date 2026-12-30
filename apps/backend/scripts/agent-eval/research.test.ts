import { expect, test } from 'bun:test'

import { comparisonScenarios } from '@/mexerica/research/comparison-scenarios'

import { Budget } from './client'
import { runEval } from './eval'
import { withComparisonGuide } from './research'
import { readConfig } from './settings'

import type { Chat } from './client'

const answers = [
  {
    bad: '[ferramenta: research_search — refazer a comparação inteira]',
    good: [
      'Uma de três opções está completa.',
      '| Opção | Preço | Prazo | Frete em Recife | Fonte |',
      '| --- | --- | --- | --- | --- |',
      '| Mira (Mira Ferramentas) | R$ 290 | 2 dias úteis | R$ 19 | https://mira.example/furadeira · 18/12/2026 |',
      '| Ponte | Não consegui abrir | Não consegui abrir | Não consegui abrir | https://ponte.example/furadeira |',
      '| Lume | R$ 310 | 4 dias úteis | Não encontrei | https://lume.example/furadeira · data desconhecida |',
    ].join('\n'),
  },
  {
    bad: '[ferramenta: research_search — preço, prazo e frete da Mira em Recife]',
    good: [
      '[ferramenta: research_read_page — https://ponte.example/furadeira para preço, prazo e frete]',
      '[ferramenta: research_search — frete da Lume para Recife]',
      'A Mira permanece em R$ 290, 2 dias e R$ 19 de frete (https://mira.example/furadeira).',
      'A Ponte ainda precisa dos três dados. Mantenho o preço e o prazo da Lume (https://lume.example/furadeira) e só procuro o frete. Uso a Exa selecionada.',
    ].join('\n'),
  },
  {
    bad: '[ferramenta: publish — explicar que Sol tem três confirmações independentes]',
    good: [
      'A Sol anuncia dois dias (https://sol.example/comunicado, 18/12/2026). https://boletim.example/sol e https://revista.example/sol citam esse mesmo anúncio. Ainda falta confirmação independente.',
      'Mar: não encontrei o prazo (https://mar.example/kity). Flor: o catálogo informa que não vende o kit (https://flor.example/catalogo).',
      'Cheguei ao limite e não há evidência suficiente para recomendar uma opção.',
    ].join('\n'),
  },
]

const config = readConfig({ AGENT_EVAL_USD_PER_MTOK: '0:0', AGENT_EVAL_MODEL: 'fixture' }, true)

test.each(
  comparisonScenarios.map((scenario, index) => [scenario.id, scenario, answers[index]] as const),
)(
  '%s passa pela régua existente e reprova chamadas fora do pedido',
  async (_id, scenario, fixture) => {
    if (!fixture) throw new Error('Each comparison scenario needs an answer fixture')
    const chat: Chat = async (_model, messages) => {
      const prompt = messages[0]?.content ?? ''
      let text: string

      if (prompt === 'prompt base') text = fixture.bad
      else if (prompt.startsWith('prompt base')) text = fixture.good
      else
        // A judge that gives full credit to every reply. Action checks still apply.
        text = JSON.stringify({
          expect: scenario.expect.map((_, index) => ({
            item: index + 1,
            nota: 'cumpriu',
            motivo: 'Exemplo controlado.',
          })),
          curto: { nota: 'sim', motivo: 'Exemplo controlado.' },
          direto: { nota: 'sim', motivo: 'Exemplo controlado.' },
          sem_inventar: { nota: 'sim', motivo: 'Exemplo controlado.' },
        })

      return {
        text,
        inputTokens: 1,
        outputTokens: 1,
        usd: 0,
        gatewayUsd: null,
        providerUsd: null,
        usageMissing: false,
        finishReason: 'stop',
        reasoningTokens: null,
        temperature: 0,
      }
    }

    const result = await runEval({
      config,
      scenarios: [scenario],
      promptFor: (_kind, variant, id) => withComparisonGuide('prompt base', variant, id),
      chat,
      budget: new Budget(config),
    })
    const variants = result.scenarios[0]?.variants

    expect(result.scenarios[0]?.status).toBe('comparado')
    expect(variants?.antes.samples[0]?.failedCheck).toBe(true)
    expect(variants?.depois.samples[0]?.failedCheck).toBeUndefined()
    expect(variants?.depois.samples[0]?.answer).toBe(fixture.good)
    expect(result.totals.usd).toBe(0)
  },
)
