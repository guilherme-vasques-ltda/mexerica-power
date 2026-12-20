import { GENERAL } from './judge'
import { VARIANTS, isValid, validCounts } from './results'

import type { Verdict } from './judge'
import type { EvalResults, Sample, ScenarioResult, Variant, VariantResult } from './results'

// How the judge's verdicts add up into the report's cells, totals and changes.
const LABEL: Record<(typeof GENERAL)[number], string> = {
  curto: 'Curto',
  direto: 'Direto',
  sem_inventar: 'Sem inventar',
}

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

/** The verdicts of a variant's valid samples: those with an answer and a grade. */
const verdictsOf = (result: VariantResult) =>
  result.samples.filter(isValid).map((sample) => sample.judge as Verdict)

const met = (verdict: Verdict) => verdict.expect.filter((entry) => entry.nota === 'cumpriu').length
const sumOf = (verdicts: Verdict[], count: (verdict: Verdict) => number) =>
  verdicts.reduce((sum, verdict) => sum + count(verdict), 0)
const yes = (key: (typeof GENERAL)[number]) => (verdict: Verdict) =>
  Number(verdict[key].nota === 'sim')

// Without a valid sample, the cell says why.
function missing(result: VariantResult) {
  if (result.samples.some((sample) => sample.noAnswer)) return 'sem resposta'
  if (result.samples.some((sample) => sample.judge === 'juiz falhou')) return 'juiz falhou'

  return result.error ? 'parado' : 'sem nota'
}

// One sample shows its marks as they are; several add up over the valid ones.
function cell(result: VariantResult, many: boolean, key?: (typeof GENERAL)[number]) {
  const verdicts = verdictsOf(result)
  const [first] = verdicts

  if (!first) return missing(result)
  if (!key) return `${sumOf(verdicts, met)}/${sumOf(verdicts, (v) => v.expect.length)}`

  return many
    ? `${sumOf(verdicts, yes(key))} de ${verdicts.length}`
    : (MARK[first[key].nota] ?? '?')
}

// With several samples, only the valid ones count, words included.
function meanWords(samples: Sample[], many: boolean) {
  const counts = samples
    .filter((sample) => !many || isValid(sample))
    .map((sample) => sample.words)
    .filter((n): n is number => typeof n === 'number')

  return counts.length ? Math.round(counts.reduce((a, b) => a + b, 0) / counts.length) : '-'
}

/** "2 de 3 → 3 de 3" when some sample did not count, so a reader knows what the cell stands on. */
export function validNote(entry: ScenarioResult, samples: number) {
  const short = VARIANTS.some(
    (variant) => entry.variants[variant].samples.filter(isValid).length < samples,
  )

  return samples > 1 && short ? ` (amostras válidas: ${validCounts(entry, samples)})` : ''
}

export function row(entry: ScenarioResult, samples: number) {
  const many = samples > 1
  const pair = (key?: (typeof GENERAL)[number]) =>
    VARIANTS.map((variant) => cell(entry.variants[variant], many, key)).join(' → ')

  return [
    `${entry.id}${validNote(entry, samples)}`,
    pair(),
    ...GENERAL.map((key) => pair(key)),
    VARIANTS.map((variant) => meanWords(entry.variants[variant].samples, many)).join(' → '),
  ]
}

// One sample keeps the judge's reason for each change; several show the count on each side.
function moves(before: Verdict[], after: Verdict[], many: boolean) {
  const [b0, a0] = [before[0] as Verdict, after[0] as Verdict]
  const tally = (verdicts: Verdict[], count: (verdict: Verdict) => number) =>
    `${sumOf(verdicts, count)} de ${verdicts.length}`
  const moved = (label: string, count: (verdict: Verdict) => number, single: () => string) => {
    const was = tally(before, count)
    const is = tally(after, count)
    const same = sumOf(before, count) * after.length === sumOf(after, count) * before.length

    if (same) return null

    return many ? `${label} (${was} → ${is})` : single()
  }

  return [
    ...b0.expect.map((item, i) =>
      moved(
        `item ${i + 1}`,
        (v) => Number(v.expect[i]?.nota === 'cumpriu'),
        () =>
          `item ${i + 1} (${MARK[item.nota]} → ${MARK[a0.expect[i]?.nota ?? ''] ?? '?'}): ${a0.expect[i]?.motivo ?? ''}`,
      ),
    ),
    ...GENERAL.map((key) =>
      moved(
        LABEL[key],
        yes(key),
        () => `${LABEL[key]} (${MARK[b0[key].nota]} → ${MARK[a0[key].nota]}): ${a0[key].motivo}`,
      ),
    ),
  ].filter((line): line is string => line !== null)
}

// The balance is the difference of the points per sample, times the samples asked for: with every
// sample valid that is the plain difference of the sums, and a lost sample does not count as a loss.
export function changes(entry: ScenarioResult, samples: number) {
  const [before, after] = VARIANTS.map((variant) => verdictsOf(entry.variants[variant])) as [
    Verdict[],
    Verdict[],
  ]

  if (!before.length || !after.length) return null
  const perSample = (verdicts: Verdict[]) => sumOf(verdicts, score) / verdicts.length
  const delta = Math.round((perSample(after) - perSample(before)) * samples * 10) / 10

  return { delta, moved: moves(before, after, samples > 1) }
}

export function totals(results: EvalResults) {
  const many = results.samples > 1
  const all = (variant: Variant) =>
    results.scenarios.flatMap((entry) => verdictsOf(entry.variants[variant]))
  const tally = (variant: Variant, count: (verdict: Verdict) => number, of: number) =>
    `${sumOf(all(variant), count)} de ${of}`

  return [
    [
      'Itens esperados cumpridos',
      ...VARIANTS.map((variant) =>
        tally(
          variant,
          met,
          sumOf(all(variant), (v) => v.expect.length),
        ),
      ),
    ],
    ...GENERAL.map((key) => [
      LABEL[key],
      ...VARIANTS.map((variant) => tally(variant, yes(key), all(variant).length)),
    ]),
    [
      'Palavras (média)',
      ...VARIANTS.map((variant) =>
        meanWords(
          results.scenarios.flatMap((entry) => entry.variants[variant].samples),
          many,
        ),
      ),
    ],
  ]
}
