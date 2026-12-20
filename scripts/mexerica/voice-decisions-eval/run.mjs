import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

import { DECISIONS_MODEL, VOICE_INTENT } from './adapters.mjs'
import { evaluate, voiceCases } from './evaluate.mjs'

const correctedModel = 'gpt-6.1-terra'
const fixtureRates = { input: 1, cachedInput: 0.5, cacheWrite: 1, output: 2 }
const usage = (input, output) => ({
  input_tokens: input,
  input_tokens_details: { cached_tokens: 0 },
  output_tokens: output,
})

function mockCases(cases) {
  return {
    mode: 'mock',
    pricing: { responses: fixtureRates, decisions: fixtureRates },
    records: cases.map(({ id, expected }, index) => ({
      id,
      responses: {
        ms: 200 + (index % 6) * 30,
        status: 200,
        body: {
          status: 'completed',
          output:
            expected === 'unknown'
              ? []
              : [{ type: 'function_call', name: 'send_to_bot', arguments: '{"text":"fixture"}' }],
          usage: usage(150, expected === 'unknown' ? 5 : 50),
        },
      },
      decisions: {
        ms: 20 + (index % 3) * 5,
        status: 200,
        body: {
          answers: [{ type: 'choice', name: VOICE_INTENT, choice: expected }],
          usage: usage(40, 0),
        },
      },
    })),
  }
}

function checkReplayModels(records) {
  for (const pair of records) {
    for (const [api, model, resultKey] of [
      ['responses', correctedModel, 'output'],
      ['decisions', DECISIONS_MODEL, 'answers'],
    ]) {
      const body = pair?.[api]?.body

      if (body?.model !== model && (body?.model !== undefined || Array.isArray(body?.[resultKey])))
        throw new Error('replay model mismatch')
    }
  }
}

export function readReplay(replay, datasetSha256) {
  if (
    !replay ||
    replay.datasetSha256 !== datasetSha256 ||
    replay.responsesModel !== correctedModel ||
    typeof replay.responsesRevision !== 'string' ||
    !/^[a-f0-9]{40}$/u.test(replay.responsesRevision) ||
    replay.decisionsModel !== DECISIONS_MODEL ||
    !Array.isArray(replay.records)
  )
    throw new Error('replay does not match the labeled dataset and corrected baseline')

  checkReplayModels(replay.records)

  return { mode: 'replay', pricing: replay.pricing, records: replay.records }
}

async function main(argv) {
  if (
    argv[0] !== '--offline' ||
    (argv.length !== 1 && !(argv.length === 3 && argv[1] === '--replay' && argv[2]))
  ) {
    console.error(
      'Usage: node scripts/mexerica/voice-decisions-eval/run.mjs --offline [--replay FILE]',
    )

    return 2
  }

  try {
    const rawCases = await readFile(new URL('./voice-cases.json', import.meta.url))
    const cases = voiceCases(JSON.parse(rawCases))
    const datasetSha256 = createHash('sha256').update(rawCases).digest('hex')
    const { mode, pricing, records } = argv[2]
      ? readReplay(JSON.parse(await readFile(argv[2], 'utf8')), datasetSha256)
      : mockCases(cases)
    const report = evaluate(cases, records, pricing, { correctedReplay: mode === 'replay' })

    console.log(JSON.stringify({ mode, datasetSha256, ...report }, null, 2))

    return 0
  } catch {
    console.error('Invalid or unreadable dataset or replay. See voice-decisions-eval/README.md.')

    return 2
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = await main(process.argv.slice(2))
