import { VARIANTS } from './eval'
import { GENERAL } from './judge'

import type { EvalResults, ScenarioResult, Variant, VariantResult } from './eval'
import type { Verdict } from './judge'

const LABEL: Record<(typeof GENERAL)[number], string> = {
  curto: 'Curto',
  direto: 'Direto',
  sem_inventar: 'Sem inventar',
}

const verdictOf = (result: VariantResult): Verdict | null =>
  result.judge && result.judge !== 'juiz falhou' ? result.judge : null

/** How many criteria a judged answer met: its expect items plus the three general ones. */
export function score(verdict: Verdict) {
  return (
    verdict.expect.filter((entry) => entry.nota === 'cumpriu').length +
    GENERAL.filter((key) => verdict[key].nota === 'sim').length
  )
}

const MARK: Record<string, string> = {
  cumpriu: 'sim',
  sim: 'sim',
  nao_cumpriu: 'não',
  nao: 'não',
  nao_da_para_saber: '?',
}

function cell(result: VariantResult, pick: (verdict: Verdict) => string) {
  if (result.noAnswer) return 'sem resposta'
  const verdict = verdictOf(result)

  if (verdict) return pick(verdict)
  if (result.judge === 'juiz falhou') return 'juiz falhou'

  return result.error ? 'parado' : 'sem nota'
}

const expectCell = (verdict: Verdict) =>
  `${verdict.expect.filter((entry) => entry.nota === 'cumpriu').length}/${verdict.expect.length}`

function row(entry: ScenarioResult) {
  const pair = (pick: (verdict: Verdict) => string) =>
    VARIANTS.map((variant) => cell(entry.variants[variant], pick)).join(' → ')
  const size = VARIANTS.map((variant) => entry.variants[variant].words ?? '-').join(' → ')

  return [
    entry.id,
    pair(expectCell),
    ...GENERAL.map((key) => pair((verdict) => MARK[verdict[key].nota] ?? '?')),
    size,
  ]
}

function table(header: string[], rows: (string | number)[][]) {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((cells) => `| ${cells.join(' | ')} |`),
  ].join('\n')
}

function changes(entry: ScenarioResult) {
  const [before, after] = VARIANTS.map((variant) => verdictOf(entry.variants[variant]))

  if (!before || !after) return null
  const moved = [
    ...before.expect.map((item, i) =>
      item.nota === after.expect[i]?.nota
        ? null
        : `item ${i + 1} (${MARK[item.nota]} → ${MARK[after.expect[i]?.nota ?? ''] ?? '?'}): ${after.expect[i]?.motivo ?? ''}`,
    ),
    ...GENERAL.map((key) =>
      before[key].nota === after[key].nota
        ? null
        : `${LABEL[key]} (${MARK[before[key].nota]} → ${MARK[after[key].nota]}): ${after[key].motivo}`,
    ),
  ].filter(Boolean)

  return { delta: score(after) - score(before), moved }
}

function totals(results: EvalResults) {
  const sum = (variant: Variant, count: (verdict: Verdict) => number) =>
    results.scenarios.reduce((acc, entry) => {
      const verdict = verdictOf(entry.variants[variant])

      return acc + (verdict ? count(verdict) : 0)
    }, 0)
  const judged = (variant: Variant) =>
    results.scenarios.filter((entry) => verdictOf(entry.variants[variant])).length

  return [
    [
      'Itens esperados cumpridos',
      ...VARIANTS.map(
        (variant) =>
          `${sum(variant, (v) => v.expect.filter((e) => e.nota === 'cumpriu').length)} de ${sum(variant, (v) => v.expect.length)}`,
      ),
    ],
    ...GENERAL.map((key) => [
      LABEL[key],
      ...VARIANTS.map(
        (variant) => `${sum(variant, (v) => Number(v[key].nota === 'sim'))} de ${judged(variant)}`,
      ),
    ]),
    [
      'Palavras (média)',
      ...VARIANTS.map((variant) => {
        const counts = results.scenarios
          .map((entry) => entry.variants[variant].words)
          .filter((n): n is number => typeof n === 'number')

        return counts.length ? Math.round(counts.reduce((a, b) => a + b, 0) / counts.length) : '-'
      }),
    ],
  ]
}

const usd = (value: number) => `US$ ${value.toFixed(4)}`
const noteOf = (note?: string) => (note ? ` (${note})` : '')

function costLines(cost: EvalResults['totals']) {
  const reported = [
    cost.providerUsd ? `- Custo informado pelo provedor: ${usd(cost.providerUsd)}.` : '',
    cost.gatewayUsd ? `- Custo informado pelo gateway: ${usd(cost.gatewayUsd)}.` : '',
  ].filter(Boolean)

  return reported.length
    ? [
        ...reported,
        '- O total acima usa, em cada chamada, o maior entre a conta por tokens e os custos informados.',
      ]
    : ['- Nem o provedor nem o gateway informaram custo; o total vem da contagem de tokens.']
}

type Change = { entry: ScenarioResult; change: ReturnType<typeof changes> }

function changeLine({ entry, change }: Change) {
  const delta = change?.delta ?? 0
  const moved = (change?.moved ?? []).map((line) => `  - ${line}`)

  return [`- **${entry.id}** (${delta > 0 ? '+' : ''}${delta}): ${entry.title}`, ...moved].join(
    '\n',
  )
}

const list = (items: Change[]) => (items.length ? items.map(changeLine).join('\n') : '- Nenhum.')

function stoppedLine(stopped: string | null) {
  if (stopped === 'teto')
    return 'Parou antes do fim porque a próxima chamada podia passar do teto de gasto.'
  if (stopped) return `Parou antes do fim por um erro na chamada ao modelo: ${stopped}.`

  return 'Rodou todos os cenários pedidos.'
}

/** The report in plain Portuguese. It never names the model, the address or the token. */
export function reportMarkdown(results: EvalResults) {
  const changed = results.scenarios.map((entry) => ({ entry, change: changes(entry) }))
  const worse = changed.filter(({ change }) => change && change.delta < 0)
  const better = changed.filter(({ change }) => change && change.delta > 0)
  const failed = results.scenarios.flatMap((entry) =>
    VARIANTS.filter((variant) => entry.variants[variant].judge === 'juiz falhou').map(
      (variant) => `${entry.id} (${variant})${noteOf(entry.variants[variant].judgeNote)}`,
    ),
  )
  const empty = results.scenarios.flatMap((entry) =>
    VARIANTS.filter((variant) => entry.variants[variant].noAnswer).map(
      (variant) => `- ${entry.id} (${variant}): ${entry.variants[variant].noAnswer}`,
    ),
  )

  return [
    '# Régua de comportamento com modelo',
    '',
    `Rodada de ${results.startedAt.slice(0, 10)}. "Antes" é o texto-base com o núcleo do Mexerica desligado; "depois", ligado. Cada célula mostra antes → depois. O juiz não sabia qual era qual.`,
    '',
    stoppedLine(results.stopped),
    results.skipped.length ? `Ficaram de fora: ${results.skipped.join(', ')}.` : '',
    '',
    '## Por cenário',
    '',
    'Itens: quantos itens esperados do cenário a resposta cumpriu. Curto, Direto e Sem inventar: nota do juiz (sim, não, ? quando ele não pôde dizer). Palavras: contadas pelo script.',
    '',
    table(
      ['Cenário', 'Itens', 'Curto', 'Direto', 'Sem inventar', 'Palavras'],
      results.scenarios.map(row),
    ),
    '',
    '## Totais',
    '',
    table(['Critério', 'Antes', 'Depois'], totals(results)),
    '',
    '## Pioraram',
    '',
    list(worse),
    '',
    '## Melhoraram',
    '',
    list(better),
    '',
    '## Sem resposta',
    '',
    empty.length
      ? `O modelo não escreveu nada nestes casos, e o cenário ficou fora da comparação (nem melhora nem piora). Um modelo que raciocina antes de responder pode gastar todo o limite de saída só raciocinando.\n\n${empty.join('\n')}`
      : '- Nenhum.',
    '',
    '## Onde o juiz falhou',
    '',
    failed.length
      ? `O juiz não devolveu uma nota válida em duas tentativas: ${failed.join(', ')}. Esses casos ficaram sem nota.`
      : '- Nenhum.',
    '',
    '## Custo',
    '',
    `- Total: ${usd(results.totals.usd)}, em ${results.totals.calls} chamadas (teto: ${usd(results.maxUsd)}).`,
    `- Tokens: ${results.totals.inputTokens} de entrada e ${results.totals.outputTokens} de saída.`,
    ...costLines(results.totals),
    '',
    '## O que esta régua não mede',
    '',
    '- Não há ferramentas de verdade: o agente só escreve qual chamaria. Cartões, Tarefas e automações não acontecem.',
    '- Não há histórico de conversa: o contexto do cenário entra como um texto curto.',
    '- Um modelo só responde, e uma amostra por cenário: uma diferença pequena pode ser acaso.',
    '- O juiz também é um modelo e erra; leia o motivo de cada nota em results.json antes de concluir.',
    '- Os cenários são roteiros iniciais, escritos por quem escreveu o texto-base.',
    '',
  ]
    .filter((line, i, all) => !(line === '' && all[i - 1] === ''))
    .join('\n')
}
