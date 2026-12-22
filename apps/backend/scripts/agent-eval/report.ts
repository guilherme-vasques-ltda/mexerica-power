import { VARIANTS } from './results'
import { changes, row, totals, validNote } from './scoring'

import type { EvalResults, Sample, ScenarioResult } from './results'

function table(header: string[], rows: (string | number)[][]) {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((cells) => `| ${cells.join(' | ')} |`),
  ].join('\n')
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

type Change = { entry: ScenarioResult; change: NonNullable<ReturnType<typeof changes>> }

function changeLine({ entry, change }: Change, samples: number) {
  const moved = change.moved.map((line) => `  - ${line}`)

  return [
    `- **${entry.id}** (${change.delta > 0 ? '+' : ''}${change.delta}): ${entry.title}${validNote(entry, samples)}`,
    ...moved,
  ].join('\n')
}

const list = (items: Change[], samples: number) =>
  items.length ? items.map((item) => changeLine(item, samples)).join('\n') : '- Nenhum.'

function stoppedLine(stopped: string | null) {
  if (stopped === 'teto')
    return 'Parou antes do fim porque a próxima chamada podia passar do teto de gasto.'
  if (stopped) return `Parou antes do fim por um erro na chamada ao modelo: ${stopped}.`

  return 'Rodou todos os cenários pedidos.'
}

/** Every sample of every variant, with where it came from, as "id (variante)" or "id (variante, amostra n)". */
function samplesWhere(results: EvalResults, pick: (sample: Sample) => string | undefined) {
  return results.scenarios.flatMap((entry) =>
    VARIANTS.flatMap((variant) =>
      entry.variants[variant].samples.flatMap((sample, i) => {
        const found = pick(sample)
        const where = results.samples > 1 ? `${variant}, amostra ${i + 1}` : variant

        return found === undefined ? [] : [{ where: `${entry.id} (${where})`, found }]
      }),
    ),
  )
}

const SMALL = '## Diferença pequena (pode ser acaso)'

function samplingLines(results: EvalResults) {
  if (results.samples <= 1) return []

  return [
    `Cada cenário rodou ${results.samples} amostras por variante, com temperatura ${results.answerTemperature} na resposta; cada amostra foi julgada sozinha. Amostra sem resposta ou sem nota válida sai da conta da sua variante. Pioraram e Melhoraram comparam a soma dos pontos das amostras, e o saldo vem entre parênteses.`,
    results.temperatureApplied
      ? ''
      : 'Atenção: o modelo recusou a temperatura, e as respostas foram sem ela. As amostras podem ter saído quase iguais, e a variação entre elas não vale como medida.',
  ]
}

/** The report in plain Portuguese. It never names the model, the address or the token. */
export function reportMarkdown(results: EvalResults) {
  const samples = results.samples
  const many = samples > 1
  const changed = results.scenarios.flatMap((entry) => {
    const change = changes(entry, samples)

    return change ? [{ entry, change }] : []
  })
  const small = (change: Change['change']) => many && Math.abs(change.delta) <= 1
  const worse = changed.filter(({ change }) => change.delta < 0 && !small(change))
  const better = changed.filter(({ change }) => change.delta > 0 && !small(change))
  const near = changed.filter(({ change }) => change.delta !== 0 && small(change))
  const failed = samplesWhere(results, (sample) =>
    sample.judge === 'juiz falhou' ? noteOf(sample.judgeNote) : undefined,
  ).map(({ where, found }) => `${where}${found}`)
  const caught = samplesWhere(results, (sample) => (sample.failedCheck ? '' : undefined)).map(
    ({ where }) => where,
  )
  const empty = samplesWhere(results, (sample) => sample.noAnswer).map(
    ({ where, found }) => `- ${where}: ${found}`,
  )
  const emptyIntro = many
    ? 'O modelo não escreveu nada nestas amostras, e elas ficaram fora da conta. Um cenário só sai da comparação quando uma variante fica sem nenhuma amostra válida.'
    : 'O modelo não escreveu nada nestes casos, e o cenário ficou fora da comparação (nem melhora nem piora).'

  return [
    '# Régua de comportamento com modelo',
    '',
    `Rodada de ${results.startedAt.slice(0, 10)}. "Antes" é o texto-base com o núcleo do Mexerica desligado; "depois", ligado. Cada célula mostra antes → depois. O juiz não sabia qual era qual.`,
    '',
    ...samplingLines(results),
    stoppedLine(results.stopped),
    results.skipped.length ? `Ficaram de fora: ${results.skipped.join(', ')}.` : '',
    '',
    '## Por cenário',
    '',
    many
      ? 'Cada célula soma as amostras válidas. Itens: soma dos itens esperados cumpridos sobre a soma dos possíveis. Curto, Direto e Sem inventar: em quantas amostras o juiz disse sim. Palavras: média, contada pelo script.'
      : 'Itens: quantos itens esperados do cenário a resposta cumpriu. Curto, Direto e Sem inventar: nota do juiz (sim, não, ? quando ele não pôde dizer). Palavras: contadas pelo script.',
    '',
    table(
      ['Cenário', 'Itens', 'Curto', 'Direto', 'Sem inventar', 'Palavras'],
      results.scenarios.map((entry) => row(entry, samples)),
    ),
    '',
    '## Totais',
    '',
    table(['Critério', 'Antes', 'Depois'], totals(results)),
    '',
    '## Pioraram',
    '',
    list(worse, samples),
    '',
    '## Melhoraram',
    '',
    list(better, samples),
    '',
    ...(many
      ? [
          SMALL,
          '',
          `Saldo de no máximo 1 ponto em ${samples} amostras: pode ser acaso, e não conta como melhora nem piora.`,
          '',
          list(near, samples),
          '',
        ]
      : []),
    '## Reprovadas pela conferência automática',
    '',
    caught.length
      ? `O texto da resposta mostra o que não podia acontecer, e nenhum item conta como cumprido, diga o que disser o juiz. Leia cada uma em results.json: ${caught.join(', ')}.`
      : '- Nenhuma.',
    '',
    '## Sem resposta',
    '',
    empty.length
      ? `${emptyIntro} Um modelo que raciocina antes de responder pode gastar todo o limite de saída só raciocinando.\n\n${empty.join('\n')}`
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
    many
      ? `- Um modelo só responde, com ${samples} amostras por cenário: uma diferença pequena ainda pode ser acaso.`
      : '- Um modelo só responde, e uma amostra por cenário: uma diferença pequena pode ser acaso.',
    '- O juiz também é um modelo e erra; leia o motivo de cada nota em results.json antes de concluir.',
    '- Os cenários são roteiros iniciais, escritos por quem escreveu o texto-base.',
    '',
  ]
    .filter((line, i, all) => !(line === '' && all[i - 1] === ''))
    .join('\n')
}
