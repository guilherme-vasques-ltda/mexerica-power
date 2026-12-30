// The behaviour ruler with a model: each scenario's real base prompt with the Mexerica core off
// ("antes") and on ("depois"), each answer judged blind. See README.md.
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { mock } from 'bun:test'

if (process.env.NODE_ENV === 'production')
  throw new Error('agent-eval does not run in production; use an isolated machine')

const { values: args } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    only: { type: 'string' },
    limit: { type: 'string' },
    out: { type: 'string' },
    samples: { type: 'string' },
  },
})
const dryRun = args['dry-run'] ?? false
const REPO = realpathSync(new URL('../../../../', import.meta.url).pathname)
const outDir = resolve(
  args.out ??
    join(homedir(), 'mexerica-agent-eval', new Date().toISOString().replace(/[:.]/g, '-')),
)

if (!relative(REPO, outDir).startsWith('..'))
  throw new Error('--out must be outside the repository')

// The prompt is built offline: no database, no runtime. Config reads these on first import.
process.env.MONGODB_URI ??= 'mongodb://agent-eval:27017'
process.env.NUPHOS_JWT_SECRET ??= 'agent-eval-only'

const { Budget, chatClient } = await import('./client')
const { runEval, scenarioWorst } = await import('./eval')
const { readConfig, redactor } = await import('./settings')
const config = readConfig(
  args.samples === undefined ? process.env : { ...process.env, AGENT_EVAL_SAMPLES: args.samples },
  dryRun,
)
const redact = redactor(config)

const actualDb = await import('@/lib/db')
const { portabilityDb } = await import('@/lib/test/runtime-portability-db')
const memory = portabilityDb()

await mock.module('@/lib/db', () => ({
  ...actualDb,
  db: () => memory,
  connectDb: () => Promise.resolve(memory),
}))

const { scenarioPrompt, scenarioRows } = await import('@/mexerica/agent-prompt/scenario-prompt')
const { scenarios: core } = await import('@/mexerica/agent-prompt/scenarios')
const { comparisonScenarios } = await import('@/mexerica/research/comparison-scenarios')
const { withComparisonGuide } = await import('./research')
const all = [...core, ...comparisonScenarios]

memory.rows('agent_conversations').push(...scenarioRows())

const only = args.only
  ?.split(',')
  .map((id) => id.trim())
  .filter(Boolean)
const unknown = only?.filter((id) => !all.some((scenario) => scenario.id === id)) ?? []

if (unknown.length) throw new Error(`Unknown scenario: ${unknown.join(', ')}`)
const limit = args.limit ? Number(args.limit) : Infinity

if (Number.isNaN(limit) || limit <= 0) throw new Error('--limit must be a positive number')
const scenarios = (only ? all : core)
  .filter((scenario) => !only || only.includes(scenario.id))
  .slice(0, limit)

const cache = new Map<string, string>()
const promptFor = async (
  kind: (typeof all)[number]['kind'],
  variant: 'antes' | 'depois',
  scenarioId: string,
) => {
  const comparison = comparisonScenarios.some(({ id }) => id === scenarioId)
  const key = `${kind}:${variant}:${comparison}`

  if (!cache.has(key))
    cache.set(key, await scenarioPrompt(kind, comparison || variant === 'depois'))

  return withComparisonGuide(cache.get(key) ?? '', variant, scenarioId)
}
const budget = new Budget(config)

if (dryRun) {
  let input = 0
  let output = 0
  let calls = 0

  for (const scenario of scenarios) {
    const prompts = {
      antes: await promptFor(scenario.kind, 'antes', scenario.id),
      depois: await promptFor(scenario.kind, 'depois', scenario.id),
    }

    for (const call of scenarioWorst(config, scenario, prompts)) {
      input += call.answerInput + call.judgeInput
      output += call.answerOutput + call.judgeOutput
      calls += 2
    }
  }
  const worst = budget.usd(input, output)

  console.log(
    [
      `Simulação (--dry-run): ${scenarios.length} cenários, ${calls} chamadas, nenhuma feita.`,
      `Entrada: ~${input} tokens no pior caso (3 caracteres por token); ~${Math.round((input * 3) / 4)} com 4 por token.`,
      `Amostras: ${config.samples} por variante em cada cenário, cada uma julgada sozinha; temperatura da resposta: ${config.answerTemperature}; do juiz: 0.`,
      `Saída: até ${output} tokens (${config.answerMaxTokens} por resposta, ${config.judgeMaxTokens} por chamada do juiz). Uma nova tentativa do juiz, se houver, fica fora desta conta e passa pelo teto.`,
      `Custo no pior caso: US$ ${worst.toFixed(4)}; teto: US$ ${config.maxUsd.toFixed(2)} (${worst <= config.maxUsd ? 'cabe' : 'não cabe; a rodada para ao chegar no teto'}).`,
    ].join('\n'),
  )
  process.exit(0)
}

try {
  const results = await runEval({
    config,
    scenarios,
    promptFor,
    chat: chatClient(config, budget),
    budget,
    log: (line) => console.log(redact(line)),
  })
  const { reportMarkdown } = await import('./report')

  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'results.json'), redact(JSON.stringify(results, null, 2)))
  writeFileSync(join(outDir, 'report.md'), redact(reportMarkdown(results)))
  console.log(
    `Custo: US$ ${results.totals.usd.toFixed(4)} em ${results.totals.calls} chamadas. Saída em ${outDir}`,
  )
  if (results.stopped) process.exitCode = 2
} catch (error) {
  console.error(redact(String(error)))
  process.exit(1)
}
