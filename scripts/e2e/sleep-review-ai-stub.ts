// The backend still reserves and records usage through the real gateway.
import { appendFileSync } from 'node:fs'

import './github-api-stub.ts'
import { GATEWAY_URL } from './mexerica-ai-steps.ts'

const realFetch = globalThis.fetch
const log = process.env.E2E_SLEEP_REVIEW_AI_LOG

if (!log) throw new Error('The review gateway stub needs a request log')

globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)

    if (!url.startsWith(GATEWAY_URL)) return realFetch(input, init)
    const body = String(init?.body)

    appendFileSync(log, `${body}\n`)
    const answer = body.includes('rode os testes')
      ? { kind: 'machine', reason: 'run' }
      : {
          kind: 'review',
          summary: 'The invoice formatter now handles empty rows.',
          findings: [
            { path: 'src/invoice.ts', line: 2, note: 'Keep the total when the rows are empty.' },
          ],
        }

    return Promise.resolve(
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }],
        usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 },
      }),
    )
  },
  { preconnect: realFetch.preconnect },
)
