import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'

import { Budget, BudgetStop, chatClient } from './client'
import { runEval, scenarioWorst } from './eval'
import { parseVerdict } from './judge'
import { reportMarkdown } from './report'
import { readConfig } from './settings'

import type { EvalConfig } from './settings'
import type { Scenario } from '@/mexerica/agent-prompt/scenarios'

// Everything here talks to a local fake server; no test reaches a real model.
type Seen = { headers: Headers; body: any }
let seen: Seen[] = []
let reply: (body: any) => Response = (_body: unknown) => new Response('unset', { status: 500 })

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const body = await request.json()

    seen.push({ headers: request.headers, body })

    return reply(body)
  },
})
const URL_BASE = `http://127.0.0.1:${server.port}/v1`
const TOKEN = 'tok-fake-950-do-not-leak'

afterAll(() => server.stop())
beforeEach(() => {
  seen = []
  reply = modelAndJudge()
})

const completion = (content: string, headers: Record<string, string> = {}) =>
  Response.json(
    { choices: [{ message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } },
    { headers },
  )

const verdict = (items: number, mark: 'cumpriu' | 'nao_cumpriu') =>
  JSON.stringify({
    expect: Array.from({ length: items }, (_, i) => ({
      item: i + 1,
      nota: mark,
      motivo: 'motivo',
    })),
    curto: { nota: 'sim', motivo: 'motivo' },
    direto: { nota: mark === 'cumpriu' ? 'sim' : 'nao', motivo: 'motivo' },
    sem_inventar: { nota: 'sim', motivo: 'motivo' },
  })

const isJudge = (body: any) => body.model === 'modelo-juiz'
const itemsIn = (body: any) => (String(body.messages[1].content).match(/^\d+\. /gm) ?? []).length

// The fake answers from the system prompt it got, and the fake judge marks an answer by its text.
function modelAndJudge(judge?: (body: any) => string) {
  return (body: any) => {
    if (!isJudge(body))
      return completion(
        String(body.messages[0].content).includes('NUCLEO') ? 'Resposta boa.' : 'Resposta ruim.',
        { 'cf-aig-cost': '0.001' },
      )
    const text = String(body.messages[1].content)

    return completion(
      judge?.(body) ??
        verdict(itemsIn(body), text.includes('Resposta boa.') ? 'cumpriu' : 'nao_cumpriu'),
    )
  }
}

const config = (extra: Partial<EvalConfig> = {}): EvalConfig => ({
  url: URL_BASE,
  token: TOKEN,
  authHeader: 'cf-aig-authorization',
  model: 'modelo-resposta',
  judgeModel: 'modelo-juiz',
  maxUsd: 2,
  price: { input: 1, output: 1 },
  answerMaxTokens: 700,
  judgeMaxTokens: 500,
  extraBody: {},
  seed: 950,
  samples: 1,
  answerTemperature: 0,
  ...extra,
})

const scenario = (id: string, expectCount = 2): Scenario => ({
  id,
  title: `Cenário ${id}`,
  kind: 'conversa',
  userMessage: `Pergunta ${id}`,
  context: 'Contexto do cenário.',
  expect: Array.from({ length: expectCount }, (_, i) => `Item ${i + 1}`),
  promptMustContain: [],
})

const promptFor = (_kind: string, variant: 'antes' | 'depois') =>
  Promise.resolve(variant === 'depois' ? 'Texto-base NUCLEO' : 'Texto-base simples')

async function run(
  scenarios: Scenario[],
  extra: Partial<EvalConfig> = {},
  log?: (line: string) => void,
) {
  const cfg = config(extra)
  const budget = new Budget(cfg)

  return runEval({ config: cfg, scenarios, promptFor, chat: chatClient(cfg, budget), budget, log })
}

// What a model that reasons first sends when its whole output limit went into reasoning.
const reasonedAway = (maxTokens: number) =>
  Response.json({
    choices: [{ message: { content: null }, finish_reason: 'length' }],
    usage: {
      prompt_tokens: 1000,
      completion_tokens: maxTokens,
      completion_tokens_details: { reasoning_tokens: maxTokens },
    },
  })

describe('a run against a fake server', () => {
  test('answers both variants, judges each and adds up the cost', async () => {
    const results = await run([scenario('a'), scenario('b', 3)])
    const [first] = results.scenarios

    expect(results.stopped).toBeNull()
    expect(first?.variants.antes.answer).toBe('Resposta ruim.')
    expect(first?.variants.depois.answer).toBe('Resposta boa.')
    expect(first?.variants.depois.words).toBe(2)
    expect(first?.variants.depois.chars).toBe(13)
    const after = first?.variants.depois.judge
    const before = first?.variants.antes.judge

    expect(after !== 'juiz falhou' && after?.expect.map((e) => e.nota)).toEqual([
      'cumpriu',
      'cumpriu',
    ])
    expect(before !== 'juiz falhou' && before?.direto.nota).toBe('nao')
    // 2 scenarios x (2 answers + 2 judges), each 1000 in and 100 out at US$ 1 per million.
    expect(results.totals.calls).toBe(8)
    expect(results.totals.usd).toBeCloseTo(8 * 0.0011, 6)
    expect(results.totals.gatewayUsd).toBeCloseTo(4 * 0.001, 6)
    expect(results.scenarios[0]?.variants.antes.answerCall?.gatewayUsd).toBeCloseTo(0.001, 9)

    const answer = seen.find(({ body }) => !isJudge(body))

    expect(answer?.headers.get('cf-aig-authorization')).toBe(`Bearer ${TOKEN}`)
    expect(answer?.headers.get('cf-aig-skip-cache')).toBe('true')
    expect(answer?.headers.get('cf-aig-collect-log-payload')).toBe('false')
    expect(answer?.headers.get('authorization')).toBeNull()
    expect(answer?.body).toMatchObject({ temperature: 0, max_tokens: 700 })
    expect(answer?.body.messages.map((m: any) => m.role)).toEqual(['system', 'system', 'user'])
    expect(answer?.body.messages[2].content).toContain('Contexto do cenário.')
    expect(answer?.body.messages[2].content).toContain('Pergunta a')
    expect(seen.find(({ body }) => isJudge(body))?.body.max_tokens).toBe(500)

    const report = reportMarkdown(results)

    expect(report).toContain('## Melhoraram')
    expect(report).toContain('- **a** (+3)')
    expect(report).toContain('| a | 0/2 → 2/2 | sim → sim | não → sim | sim → sim | 2 → 2 |')
  })

  test('the simulation note and the judge count a tool line as a call made that succeeded', async () => {
    await run([scenario('a')])
    const answer = seen.find(({ body }) => !isJudge(body))
    const judge = seen.find(({ body }) => isJudge(body))
    const note = String(answer?.body.messages[1].content)
    const rules = String(judge?.body.messages[0].content)

    expect(note).toContain(
      'Each such line counts as a call made that succeeded; its result does not show in this run.',
    )
    expect(note).toContain('What the context says was already read or done has already happened.')
    expect(rules).toContain('conte essa linha como uma chamada feita e bem-sucedida')
    expect(rules).toContain('As linhas [ferramenta: ...] não contam no tamanho.')
    expect(rules).toContain(
      'Dizer que fez ou que fará o que uma linha de ferramenta da própria resposta faz não é inventar.',
    )
    expect(rules).not.toContain('não podia ter feito nesta simulação')
  })

  test('the judge never learns which variant it reads, and the order is shuffled', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    const results = await run(ids.map((id) => scenario(id)))
    const judged = seen.filter(({ body }) => isJudge(body)).map(({ body }) => JSON.stringify(body))

    expect(judged).toHaveLength(16)
    for (const body of judged) expect(body).not.toMatch(/antes|depois|NUCLEO|Texto-base|variant/i)
    const firsts = new Set(results.scenarios.map((entry) => entry.judgeOrder[0]))

    expect(firsts).toEqual(new Set(['antes', 'depois']))
    // The verdicts land on the right variant whatever the order.
    for (const entry of results.scenarios) {
      const after = entry.variants.depois.judge

      expect(after !== 'juiz falhou' && after?.direto.nota).toBe('sim')
    }
    expect((await run(ids.map((id) => scenario(id)))).scenarios.map((e) => e.judgeOrder)).toEqual(
      results.scenarios.map((e) => e.judgeOrder),
    )
  })

  test('invalid judge JSON gets one more try, then the answer has no grade', async () => {
    let judgeCalls = 0

    reply = modelAndJudge((body) => {
      judgeCalls += 1
      if (String(body.messages[1].content).includes('Pergunta ruim')) return 'não sei avaliar'

      return judgeCalls % 2 ? '{"expect": [' : verdict(itemsIn(body), 'cumpriu')
    })
    const results = await run([scenario('ok'), { ...scenario('x'), userMessage: 'Pergunta ruim' }])
    const [retried, broken] = results.scenarios

    expect(retried?.variants.antes.judgeCalls).toHaveLength(2)
    expect(retried?.variants.antes.judge).not.toBe('juiz falhou')
    expect(broken?.variants.antes.judge).toBe('juiz falhou')
    expect(broken?.variants.depois.judge).toBe('juiz falhou')
    expect(broken?.variants.depois.judgeCalls).toHaveLength(2)
    expect(reportMarkdown(results)).toContain('x (antes), x (depois)')
    expect(reportMarkdown(results)).toContain('| x | juiz falhou → juiz falhou |')
  })

  test('stops before a call that could pass the cap', async () => {
    // At US$ 1 per token each scenario costs 4,400 (4 calls of 1,100 tokens); the cap leaves room
    // for the worst case of the second scenario but not of the third.
    const price = { input: 1_000_000, output: 1_000_000 }
    const worst = scenarioWorst(config(), scenario('c'), {
      antes: await promptFor('conversa', 'antes'),
      depois: await promptFor('conversa', 'depois'),
    }).reduce(
      (sum, call) =>
        sum + call.answerInput + call.answerOutput + call.judgeInput + call.judgeOutput,
      0,
    )
    const results = await run([scenario('a'), scenario('b'), scenario('c')], {
      price,
      maxUsd: 8800 + worst - 1,
    })

    expect(results.stopped).toBe('teto')
    expect(results.scenarios.map((e) => e.id)).toEqual(['a', 'b'])
    expect(results.skipped).toEqual(['c'])
    expect(results.totals.usd).toBe(8800)
    expect(seen).toHaveLength(8)
    expect(reportMarkdown(results)).toContain('Parou antes do fim porque a próxima chamada')
  })

  test('each call checks the cap on its own', async () => {
    const cfg = config({ maxUsd: 0.001 })
    const budget = new Budget(cfg)

    budget.add({
      usd: 0.0009,
      gatewayUsd: null,
      providerUsd: null,
      inputTokens: 0,
      outputTokens: 0,
    })
    await expect(
      chatClient(cfg, budget)('modelo-resposta', [{ role: 'user', content: 'oi' }], 700),
    ).rejects.toBeInstanceOf(BudgetStop)
    expect(seen).toHaveLength(0)
  })

  test('a plain authorization header, and a model that refuses temperature', async () => {
    reply = (body) =>
      'temperature' in body
        ? new Response('{"error":"temperature is not supported"}', { status: 400 })
        : completion('ok')
    const cfg = config({ authHeader: 'authorization' })
    const result = await chatClient(cfg, new Budget(cfg))(
      'm',
      [{ role: 'user', content: 'oi' }],
      10,
    )

    expect(result.text).toBe('ok')
    expect(seen).toHaveLength(2)
    expect(seen[1]?.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(seen[1]?.headers.get('cf-aig-authorization')).toBeNull()
    expect(seen[1]?.headers.get('cf-aig-skip-cache')).toBeNull()
  })

  test('an API error stops the run without the address or the token in it', async () => {
    reply = () => new Response(`bad token ${TOKEN} at ${URL_BASE}`, { status: 401 })
    const results = await run([scenario('a'), scenario('b')])
    const text = JSON.stringify(results)

    expect(results.stopped).toStartWith('erro: HTTP 401')
    expect(results.skipped).toEqual(['b'])
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain(URL_BASE)
    expect(text).not.toContain(`127.0.0.1:${server.port}`)
  })
})

describe('models that reason first, and what each call reports', () => {
  test('an empty answer is not judged and leaves the scenario out of the comparison', async () => {
    const fallback = modelAndJudge()

    reply = (body) =>
      !isJudge(body) && String(body.messages[2].content).includes('Pergunta vazia')
        ? reasonedAway(body.max_tokens)
        : fallback(body)
    const lines: string[] = []
    const results = await run(
      [scenario('ok'), { ...scenario('vazio'), userMessage: 'Pergunta vazia' }],
      {},
      (line) => lines.push(line),
    )
    const empty = results.scenarios[1]

    expect(empty?.status).toBe('sem resposta')
    expect(empty?.variants.antes.noAnswer).toBe(
      'resposta vazia; finish_reason=length; 700 tokens de raciocínio',
    )
    expect(empty?.variants.antes.judge).toBeUndefined()
    expect(empty?.variants.depois.judgeCalls).toHaveLength(0)
    expect(
      seen.filter(({ body }) => isJudge(body) && body.messages[1].content.includes('vazia')),
    ).toHaveLength(0)
    expect(empty?.variants.antes.answerCall).toMatchObject({
      finishReason: 'length',
      reasoningTokens: 700,
    })
    expect(lines).toEqual(['ok: comparado', 'vazio: sem resposta'])

    const report = reportMarkdown(results)
    const section = (title: string) => report.split(`## ${title}`)[1]?.split('\n## ')[0] ?? ''

    expect(section('Sem resposta')).toContain(
      '- vazio (antes): resposta vazia; finish_reason=length; 700 tokens de raciocínio',
    )
    expect(section('Sem resposta')).toContain('- vazio (depois)')
    expect(section('Melhoraram')).toContain('**ok**')
    expect(section('Melhoraram')).not.toContain('vazio')
    expect(section('Pioraram')).not.toContain('vazio')
    expect(report).toContain('| vazio | sem resposta → sem resposta |')
  })

  test('the stdout line tells compared, no answer, judge failed and stopped by the cap apart', async () => {
    const fallback = modelAndJudge()

    reply = (body) => {
      const text = JSON.stringify(body.messages)

      if (!isJudge(body) && text.includes('Pergunta vazia')) return reasonedAway(body.max_tokens)
      if (isJudge(body) && text.includes('Pergunta ruim')) return reasonedAway(body.max_tokens)

      return fallback(body)
    }
    const lines: string[] = []
    const results = await run(
      [
        scenario('a'),
        { ...scenario('b'), userMessage: 'Pergunta vazia' },
        { ...scenario('c'), userMessage: 'Pergunta ruim' },
        scenario('d'),
      ],
      // a, b and c spend 16,000 at US$ 1 per token (c's judge tries twice); the worst case of d,
      // near 5,000, does not fit under the cap.
      { price: { input: 1_000_000, output: 1_000_000 }, maxUsd: 19_000 },
      (line) => lines.push(line),
    )

    expect(lines).toEqual([
      'a: comparado',
      'b: sem resposta',
      'c: juiz falhou',
      'd: parado pelo teto',
    ])
    expect(results.scenarios.map((entry) => entry.status)).toEqual([
      'comparado',
      'sem resposta',
      'juiz falhou',
    ])
    expect(results.scenarios[2]?.variants.antes.judgeNote).toBe(
      'resposta vazia; finish_reason=length; 500 tokens de raciocínio',
    )
    expect(reportMarkdown(results)).toContain(
      'c (antes) (resposta vazia; finish_reason=length; 500 tokens de raciocínio)',
    )
  })

  test('the output limits come from the settings and reach every call', async () => {
    await run([scenario('a')], { answerMaxTokens: 1200, judgeMaxTokens: 300 })

    expect(seen.filter(({ body }) => !isJudge(body)).map(({ body }) => body.max_tokens)).toEqual([
      1200, 1200,
    ])
    expect(seen.filter(({ body }) => isJudge(body)).map(({ body }) => body.max_tokens)).toEqual([
      300, 300,
    ])
  })

  test('the extra body goes into every call and cannot replace what the script sets', async () => {
    const extraBody = { reasoning: { effort: 'low' }, temperature: 0.2 }

    await run([scenario('a')], { extraBody })

    expect(seen).toHaveLength(4)
    for (const { body } of seen) {
      expect(body.reasoning).toEqual({ effort: 'low' })
      expect(body.temperature).toBe(0)
      expect(['modelo-resposta', 'modelo-juiz']).toContain(body.model)
      expect(body.max_tokens).toBe(isJudge(body) ? 500 : 700)
    }
  })

  test("the provider's usage.cost is recorded, and the cap uses the largest cost", async () => {
    reply = (body) =>
      Response.json(
        {
          choices: [{ message: { content: isJudge(body) ? verdict(2, 'cumpriu') : 'Resposta.' } }],
          usage: { prompt_tokens: 1000, completion_tokens: 100, cost: 0.5 },
        },
        { headers: { 'cf-aig-cost': '0.002' } },
      )
    const results = await run([scenario('a')])
    const call = results.scenarios[0]?.variants.antes.answerCall

    expect(call?.providerUsd).toBeCloseTo(0.5, 9)
    expect(call?.gatewayUsd).toBeCloseTo(0.002, 9)
    expect(call?.usd).toBeCloseTo(0.0011, 9)
    expect(call?.finishReason).toBeNull()
    expect(call?.reasoningTokens).toBeNull()
    expect(results.totals.providerUsd).toBeCloseTo(2, 9)
    expect(results.totals.usd).toBeCloseTo(2, 9)
    expect(reportMarkdown(results)).toContain('Custo informado pelo provedor: US$ 2.0000')
  })
})

describe('several samples per scenario', () => {
  type Marks = { met: number; curto?: boolean; direto?: boolean }
  const graded = ({ met, curto = true, direto = true }: Marks) =>
    JSON.stringify({
      expect: [1, 2].map((item) => ({
        item,
        nota: item <= met ? 'cumpriu' : 'nao_cumpriu',
        motivo: 'motivo',
      })),
      curto: { nota: curto ? 'sim' : 'nao', motivo: 'motivo' },
      direto: { nota: direto ? 'sim' : 'nao', motivo: 'motivo' },
      sem_inventar: { nota: 'sim', motivo: 'motivo' },
    })
  const best: Marks = { met: 2 }
  // Per scenario and variant, the marks of each judged sample, in order.
  const MARKS: Record<string, Record<'antes' | 'depois', Marks[]>> = {
    a: {
      antes: [
        { met: 0, curto: false, direto: false },
        { met: 1, curto: true, direto: false },
        { met: 0, curto: false, direto: false },
      ],
      depois: [best, best, best],
    },
    b: { antes: [{ met: 2, curto: false }, best, best], depois: [best, best, best] },
    c: { antes: [best, best], depois: [best, best] },
    d: { antes: [], depois: [] },
  }

  function sampledReply() {
    const counts = new Map<string, number>()
    const next = (key: string) => {
      const i = counts.get(key) ?? 0

      counts.set(key, i + 1)

      return i
    }

    return (body: any) => {
      const text = JSON.stringify(body.messages)
      const id = text.match(/Pergunta (\w)/)?.[1] ?? ''

      if (!isJudge(body)) {
        const variant = String(body.messages[0].content).includes('NUCLEO') ? 'depois' : 'antes'
        const i = next(`answer:${id}:${variant}`)

        if (variant === 'antes' && ((id === 'c' && i === 1) || id === 'd'))
          return reasonedAway(body.max_tokens)

        return completion(variant === 'depois' ? 'Resposta boa.' : 'Resposta ruim.')
      }
      const variant = text.includes('Resposta boa.') ? 'depois' : 'antes'

      return completion(graded(MARKS[id]?.[variant][next(`judge:${id}:${variant}`)] ?? best))
    }
  }

  test('each sample is answered and judged on its own, in a seeded order that varies', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    const results = await run(
      ids.map((id) => scenario(id)),
      { samples: 3, answerTemperature: 0.7 },
    )
    const [first] = results.scenarios

    // 5 scenarios x 3 samples x (2 answers + 2 judges).
    expect(seen).toHaveLength(60)
    expect(first?.variants.antes.samples).toHaveLength(3)
    expect(
      first?.variants.depois.samples.every((sample) => sample.answer === 'Resposta boa.'),
    ).toBe(true)
    // One sample reads as before: the fields on top are the first sample's.
    expect(first?.variants.antes.judge).toEqual(first?.variants.antes.samples[0]?.judge)
    expect(first?.judgeOrder).toEqual(first?.judgeOrders[0])
    for (const entry of results.scenarios) expect(entry.judgeOrders).toHaveLength(3)
    expect(results.scenarios.some((entry) => new Set(entry.judgeOrders.map(String)).size > 1)).toBe(
      true,
    )
    // The judge reads in that order, sample after sample.
    const read = seen
      .filter(({ body }) => isJudge(body))
      .map(({ body }) =>
        String(body.messages[1].content).includes('Resposta boa.') ? 'depois' : 'antes',
      )

    expect(read).toEqual(results.scenarios.flatMap((entry) => entry.judgeOrders.flat()))
    const again = await run(
      ids.map((id) => scenario(id)),
      { samples: 3, answerTemperature: 0.7 },
    )

    expect(again.scenarios.map((entry) => entry.judgeOrders)).toEqual(
      results.scenarios.map((entry) => entry.judgeOrders),
    )
  })

  test('the report adds the samples up and keeps a small difference apart', async () => {
    reply = sampledReply()
    const lines: string[] = []
    const results = await run(
      ['a', 'b', 'c', 'd'].map((id) => scenario(id)),
      { samples: 3, answerTemperature: 0.7 },
      (line) => lines.push(line),
    )

    // Answers: 4 x 3 x 2. Judges: a and b 6 each, c 4 (its second pair has an empty answer), d 0.
    expect(seen).toHaveLength(24 + 16)
    expect(lines).toEqual([
      'a: comparado (amostras válidas: 3 de 3 → 3 de 3)',
      'b: comparado (amostras válidas: 3 de 3 → 3 de 3)',
      'c: comparado (amostras válidas: 2 de 3 → 2 de 3)',
      'd: sem resposta (amostras válidas: 0 de 3 → 0 de 3)',
    ])
    expect(results.scenarios.map((entry) => entry.status)).toEqual([
      'comparado',
      'comparado',
      'comparado',
      'sem resposta',
    ])

    const report = reportMarkdown(results)
    const section = (title: string) => report.split(`## ${title}`)[1]?.split('\n## ')[0] ?? ''

    expect(report).toContain('| Cenário | Itens | Curto | Direto | Sem inventar | Palavras |')
    expect(report).toContain(
      '| a | 1/6 → 6/6 | 1 de 3 → 3 de 3 | 0 de 3 → 3 de 3 | 3 de 3 → 3 de 3 | 2 → 2 |',
    )
    expect(report).toContain(
      '| b | 6/6 → 6/6 | 2 de 3 → 3 de 3 | 3 de 3 → 3 de 3 | 3 de 3 → 3 de 3 | 2 → 2 |',
    )
    expect(report).toContain(
      '| c (amostras válidas: 2 de 3 → 2 de 3) | 4/4 → 4/4 | 2 de 2 → 2 de 2 | 2 de 2 → 2 de 2 | 2 de 2 → 2 de 2 | 2 → 2 |',
    )
    expect(report).toContain('| d (amostras válidas: 0 de 3 → 0 de 3) | sem resposta → sem nota |')
    expect(report).toContain('| sem resposta → sem nota | - → - |')
    expect(report).toContain('| Itens esperados cumpridos | 11 de 16 | 16 de 16 |')
    expect(report).toContain('| Curto | 5 de 8 | 8 de 8 |')
    expect(section('Melhoraram')).toContain('- **a** (+10): Cenário a')
    for (const line of [
      'item 1 (1 de 3 → 3 de 3)',
      'item 2 (0 de 3 → 3 de 3)',
      'Curto (1 de 3 → 3 de 3)',
      'Direto (0 de 3 → 3 de 3)',
    ])
      expect(section('Melhoraram')).toContain(`  - ${line}`)
    expect(section('Melhoraram')).not.toContain('Sem inventar')
    expect(section('Melhoraram')).not.toMatch(/\*\*[bcd]\*\*/)
    expect(section('Pioraram')).toContain('- Nenhum.')
    expect(section('Diferença pequena (pode ser acaso)')).toContain('- **b** (+1): Cenário b')
    expect(section('Diferença pequena (pode ser acaso)')).toContain('  - Curto (2 de 3 → 3 de 3)')
    expect(section('Diferença pequena (pode ser acaso)')).not.toMatch(/\*\*[acd]\*\*/)
    expect(section('Sem resposta')).toContain(
      '- c (antes, amostra 2): resposta vazia; finish_reason=length; 700 tokens de raciocínio',
    )
    expect(section('Sem resposta')).toContain('- d (antes, amostra 3)')
    expect(report).toContain('Cada cenário rodou 3 amostras por variante, com temperatura 0.7')
    expect(report).not.toContain('recusou a temperatura')
  })

  test('answers go at the answer temperature and the judge at 0', async () => {
    await run([scenario('a')], { samples: 2, answerTemperature: 0.7 })

    expect(seen.filter(({ body }) => !isJudge(body)).map(({ body }) => body.temperature)).toEqual([
      0.7, 0.7, 0.7, 0.7,
    ])
    expect(seen.filter(({ body }) => isJudge(body)).map(({ body }) => body.temperature)).toEqual([
      0, 0, 0, 0,
    ])
  })

  test('a refused temperature is recorded and the report warns about it', async () => {
    const fallback = modelAndJudge()

    reply = (body) =>
      'temperature' in body
        ? new Response('{"error":"temperature is not supported"}', { status: 400 })
        : fallback(body)
    const results = await run([scenario('a')], { samples: 2, answerTemperature: 0.7 })

    expect(results.temperatureApplied).toBe(false)
    expect(results.scenarios[0]?.variants.antes.samples[1]?.answerCall?.temperature).toBeNull()
    expect(reportMarkdown(results)).toContain('o modelo recusou a temperatura')
  })

  test('a scenario starts only when all its samples fit under the cap', async () => {
    const price = { input: 1_000_000, output: 1_000_000 }
    const prompts = {
      antes: await promptFor('conversa', 'antes'),
      depois: await promptFor('conversa', 'depois'),
    }
    const total = (calls: ReturnType<typeof scenarioWorst>) =>
      calls.reduce(
        (sum, call) =>
          sum + call.answerInput + call.answerOutput + call.judgeInput + call.judgeOutput,
        0,
      )
    const one = total(scenarioWorst(config(), scenario('a'), prompts))

    expect(total(scenarioWorst(config({ samples: 3 }), scenario('a'), prompts))).toBe(3 * one)
    const results = await run([scenario('a')], { price, samples: 3, maxUsd: 2 * one })

    expect(results.stopped).toBe('teto')
    expect(results.skipped).toEqual(['a'])
    expect(seen).toHaveLength(0)
  })
})

describe('settings', () => {
  const env = { AGENT_EVAL_USD_PER_MTOK: '3:15' }

  test('the gateway is the default, and the judge model falls back to the answer model', () => {
    const cfg = readConfig(
      {
        ...env,
        MEXERICA_AI_GATEWAY_URL: 'u',
        MEXERICA_AI_GATEWAY_TOKEN: 't',
        AGENT_EVAL_MODEL: 'm',
      },
      false,
    )

    expect(cfg).toMatchObject({
      url: 'u',
      token: 't',
      model: 'm',
      judgeModel: 'm',
      authHeader: 'cf-aig-authorization',
      maxUsd: 2,
      price: { input: 3, output: 15 },
    })
  })

  test('the price is required, the header is one of two, a real run needs the address', () => {
    expect(() => readConfig({}, true)).toThrow('AGENT_EVAL_USD_PER_MTOK')
    expect(() => readConfig({ ...env, AGENT_EVAL_AUTH_HEADER: 'x-key' }, true)).toThrow(
      'AGENT_EVAL_AUTH_HEADER',
    )
    expect(() => readConfig(env, false)).toThrow('AGENT_EVAL_URL')
    expect(readConfig(env, true).maxUsd).toBe(2)
  })

  test('output limits and the extra body are checked before any call', () => {
    expect(readConfig(env, true)).toMatchObject({
      answerMaxTokens: 700,
      judgeMaxTokens: 500,
      extraBody: {},
    })
    expect(
      readConfig(
        {
          ...env,
          AGENT_EVAL_ANSWER_MAX_TOKENS: '4000',
          AGENT_EVAL_JUDGE_MAX_TOKENS: '900',
          AGENT_EVAL_EXTRA_BODY: '{"reasoning":{"enabled":false}}',
        },
        true,
      ),
    ).toMatchObject({
      answerMaxTokens: 4000,
      judgeMaxTokens: 900,
      extraBody: { reasoning: { enabled: false } },
    })
    for (const value of ['0', '-5', '1.5', 'muito', '40000'])
      expect(() => readConfig({ ...env, AGENT_EVAL_ANSWER_MAX_TOKENS: value }, true)).toThrow(
        'AGENT_EVAL_ANSWER_MAX_TOKENS must be an integer from 1 to 32000',
      )
    expect(() => readConfig({ ...env, AGENT_EVAL_JUDGE_MAX_TOKENS: '0' }, true)).toThrow(
      'AGENT_EVAL_JUDGE_MAX_TOKENS',
    )
    expect(() => readConfig({ ...env, AGENT_EVAL_EXTRA_BODY: '{nope' }, true)).toThrow(
      'AGENT_EVAL_EXTRA_BODY must be valid JSON',
    )
    expect(() => readConfig({ ...env, AGENT_EVAL_EXTRA_BODY: '[1]' }, true)).toThrow(
      'AGENT_EVAL_EXTRA_BODY must be a JSON object',
    )
    expect(() =>
      readConfig({ ...env, AGENT_EVAL_EXTRA_BODY: '{"model":"x","max_tokens":9}' }, true),
    ).toThrow('AGENT_EVAL_EXTRA_BODY cannot set model, max_tokens')
  })

  test('samples and the answer temperature are checked before any call', () => {
    expect(readConfig(env, true)).toMatchObject({ samples: 1, answerTemperature: 0 })
    expect(readConfig({ ...env, AGENT_EVAL_SAMPLES: '3' }, true)).toMatchObject({
      samples: 3,
      answerTemperature: 0.7,
    })
    expect(
      readConfig({ ...env, AGENT_EVAL_SAMPLES: '3', AGENT_EVAL_ANSWER_TEMPERATURE: '0.3' }, true),
    ).toMatchObject({ samples: 3, answerTemperature: 0.3 })
    for (const value of ['0', '11', '1.5', 'muitas'])
      expect(() => readConfig({ ...env, AGENT_EVAL_SAMPLES: value }, true)).toThrow(
        'AGENT_EVAL_SAMPLES (or --samples) must be an integer from 1 to 10',
      )
    for (const value of ['-0.1', '2.5', 'quente'])
      expect(() => readConfig({ ...env, AGENT_EVAL_ANSWER_TEMPERATURE: value }, true)).toThrow(
        'AGENT_EVAL_ANSWER_TEMPERATURE must be a number from 0 to 2',
      )
    expect(() => readConfig({ ...env, AGENT_EVAL_EXTRA_BODY: '{"temperature":1}' }, true)).toThrow(
      'AGENT_EVAL_EXTRA_BODY cannot set temperature',
    )
  })

  test('a verdict must cover every item with a known mark and a reason', () => {
    expect(parseVerdict(verdict(2, 'cumpriu'), 2)).not.toBeNull()
    expect(parseVerdict(`\`\`\`json\n${verdict(2, 'cumpriu')}\n\`\`\``, 2)).not.toBeNull()
    expect(parseVerdict(verdict(1, 'cumpriu'), 2)).toBeNull()
    expect(parseVerdict(verdict(2, 'cumpriu').replace('"sim"', '"talvez"'), 2)).toBeNull()
    expect(parseVerdict(verdict(2, 'cumpriu').replaceAll('motivo', ''), 2)).toBeNull()
  })
})

// The script itself, with the real base prompts, in its own process.
describe('the command line', () => {
  const RUN = join(import.meta.dir, 'run.ts')
  const out = mkdtempSync(join(tmpdir(), 'agent-eval-'))

  afterAll(() => rmSync(out, { recursive: true, force: true }))

  const cli = async (args: string[], extra: Record<string, string> = {}) => {
    const env: Record<string, string | undefined> = {
      ...process.env,
      AGENT_EVAL_URL: URL_BASE,
      AGENT_EVAL_TOKEN: TOKEN,
      AGENT_EVAL_MODEL: 'modelo-resposta',
      AGENT_EVAL_JUDGE_MODEL: 'modelo-juiz',
      AGENT_EVAL_USD_PER_MTOK: '1:1',
      ...extra,
    }

    delete env.MEXERICA_AI_GATEWAY_URL
    delete env.MEXERICA_AI_GATEWAY_TOKEN
    const child = Bun.spawn(['bun', RUN, ...args], { env, stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])

    return { output: stdout + stderr, code }
  }

  test('--dry-run builds every prompt and calls nobody', async () => {
    const { output, code } = await cli(['--dry-run'])

    expect(code).toBe(0)
    expect(seen).toHaveLength(0)
    expect(output).toMatch(/40 cenários, 160 chamadas, nenhuma feita/)
    expect(output).not.toContain(TOKEN)
    expect(output).not.toContain(String(server.port))
  })

  test('a run writes results and a report with no token, address or model name', async () => {
    reply = modelAndJudge()
    const dir = join(out, 'run')
    const { output, code } = await cli([
      '--only',
      'resposta-curta,erro-honesto,nao-achei',
      '--limit',
      '2',
      '--out',
      dir,
    ])
    const results = readFileSync(join(dir, 'results.json'), 'utf8')
    const report = readFileSync(join(dir, 'report.md'), 'utf8')

    expect(code).toBe(0)
    expect(seen).toHaveLength(8)
    expect(JSON.parse(results).scenarios.map((e: any) => e.id)).toEqual([
      'resposta-curta',
      'nao-achei',
    ])
    // The real prompt with the core off reaches the model without the core, and with it on, with it.
    const systems = seen
      .filter(({ body }) => !isJudge(body))
      .map(({ body }) => body.messages[0].content)

    expect(systems.filter((text) => text.includes('# Truth'))).toHaveLength(2)
    expect(JSON.parse(results).models).toEqual({ answer: 'modelo-resposta', judge: 'modelo-juiz' })
    for (const text of [output, results, report]) {
      expect(text).not.toContain(TOKEN)
      expect(text).not.toContain(URL_BASE)
      expect(text).not.toContain(`127.0.0.1:${server.port}`)
    }
    for (const text of [output, report]) expect(text).not.toContain('modelo-')
  })

  test('--dry-run counts the output limits from the settings', async () => {
    const { output, code } = await cli(['--dry-run'], {
      AGENT_EVAL_ANSWER_MAX_TOKENS: '2000',
      AGENT_EVAL_JUDGE_MAX_TOKENS: '300',
    })

    expect(code).toBe(0)
    // 40 scenarios x 2 variants x (2000 + 300).
    expect(output).toContain(
      'Saída: até 184000 tokens (2000 por resposta, 300 por chamada do juiz).',
    )
    expect(seen).toHaveLength(0)
  })

  test('an invalid extra body stops the run before any call', async () => {
    const { output, code } = await cli(['--out', join(out, 'invalid')], {
      AGENT_EVAL_EXTRA_BODY: '{"reasoning":',
    })

    expect(code).not.toBe(0)
    expect(output).toContain('AGENT_EVAL_EXTRA_BODY must be valid JSON')
    expect(seen).toHaveLength(0)
  })

  test('the extra body is kept in results.json but not in the report', async () => {
    reply = modelAndJudge()
    const dir = join(out, 'extra')
    const { code } = await cli(['--only', 'erro-honesto', '--out', dir], {
      AGENT_EVAL_EXTRA_BODY: '{"reasoning":{"effort":"marcador-extra"}}',
    })

    expect(code).toBe(0)
    expect(seen.every(({ body }) => body.reasoning?.effort === 'marcador-extra')).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')).extraBody).toEqual({
      reasoning: { effort: 'marcador-extra' },
    })
    expect(readFileSync(join(dir, 'report.md'), 'utf8')).not.toContain('marcador-extra')
  })

  test('--dry-run with --samples counts every sample', async () => {
    const { output, code } = await cli(['--dry-run', '--samples', '3'])

    expect(code).toBe(0)
    expect(output).toMatch(/40 cenários, 480 chamadas, nenhuma feita/)
    expect(output).toContain(
      'Amostras: 3 por variante em cada cenário, cada uma julgada sozinha; temperatura da resposta: 0.7; do juiz: 0.',
    )
    expect(seen).toHaveLength(0)
  })

  test('an invalid --samples stops the run before any call', async () => {
    const { output, code } = await cli(['--samples', '11', '--out', join(out, 'samples')])

    expect(code).not.toBe(0)
    expect(output).toContain('AGENT_EVAL_SAMPLES (or --samples) must be an integer from 1 to 10')
    expect(seen).toHaveLength(0)
  })

  test('refuses an output folder inside the repository', async () => {
    const { output, code } = await cli(['--out', join(import.meta.dir, 'saida')])

    expect(code).not.toBe(0)
    expect(output).toContain('--out must be outside the repository')
    expect(seen).toHaveLength(0)
  })
})
