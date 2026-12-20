// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createRestAdapters } from './rest'

import type { Remote, Target } from './adapter'
import type { RestTransport } from './rest'

export const token = 'test-secret-never-a-real-key'
export const target: Target = {
  provider: 'cloudroom',
  project: 'checkout',
  endpoint: 'https://core.example.test',
  agent: 'codex',
}
export const key = '6f1c2d4e-0000-4000-8000-000000000001-0'
export const session = `cr_${key}`
export const run = `${key}_p`
export const remote: Remote = { id: session, runId: run, status: 'running' }
export const accepted = (id = session) =>
  Response.json({ session_id: id, receipt: { state: 'accepted' }, saving: false }, { status: 202 })
export const record = (sequence: number, kind: string, data: unknown) => ({
  sequence,
  session_id: session,
  kind,
  data,
})

/** Answers each request with the next response in order; an Error rejects like a network failure. */
export function harness(...responses: unknown[]) {
  const calls: { url: string; init: RequestInit; body: unknown }[] = []
  const transport: RestTransport = (url, init) => {
    calls.push({
      url,
      init,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    })
    const response = responses.shift()

    if (response instanceof Error) return Promise.reject(response)
    if (response === undefined) return Promise.reject(new Error('Unexpected mocked request'))

    return Promise.resolve(response instanceof Response ? response : Response.json(response))
  }

  return { cloudroom: createRestAdapters(transport).cloudroom, calls }
}
