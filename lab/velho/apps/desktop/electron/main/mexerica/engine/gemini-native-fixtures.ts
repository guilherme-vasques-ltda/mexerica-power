import type { GeminiNativeOptions } from './gemini-native.ts'
import type { NativeTool } from './tool-exchange-contract.ts'

export const model = 'gemini-3.6-flash'
export const baseUrl = 'https://generativelanguage.googleapis.com/v1beta/openai'
export const credential = 'fixture-google-key-0123456789'
const observedAt = new Date(Date.now() - 1000).toISOString()
const expiresAt = new Date(Date.now() + 300_000).toISOString()
const scope = {
  team: 'team',
  person: 'person',
  target: { kind: 'device', reference: 'target' } as const,
  binding: 'binding',
  bindingRevision: '1',
  credentialRevision: '1',
  termsRevision: '1',
}
const delivery = { client: '1', adapter: '1', session: 'session' }

function claim<Kind extends 'authorization' | 'choice' | 'implementation' | 'policy'>(kind: Kind) {
  return {
    status: 'yes' as const,
    evidence: [{ kind, reference: `fixture-${kind}`, observedAt }],
  }
}

export const access = ((identity) => ({
  eligible: { professional: true, adult: true, region: true },
  billing: { state: 'active', project: 'fixture-project' },
  scope,
  delivery,
  implementation: claim('implementation'),
  policy: claim('policy'),
  choice: claim('choice'),
  observation: {
    identity,
    schemaVersion: 1,
    scope,
    observedAt,
    expiresAt,
    authorization: claim('authorization'),
    access: { type: 'api-key', region: 'BR', project: 'fixture-project' },
    proofs: [
      {
        identity,
        schemaVersion: 1,
        scope,
        delivery,
        observedAt,
        expiresAt,
        kind: identity.operation === 'tools' ? 'tool-call' : 'operation',
        outcome: 'supported',
        cost: 'paid',
        consent: 'granted',
        reference: 'fixture-proof',
      },
    ],
  },
})) satisfies GeminiNativeOptions['access']

export const frame = (parts: unknown[], end = false, extra = {}) => ({
  candidates: [
    {
      index: 0,
      content: { role: 'model', parts },
      ...(end && { finishReason: 'STOP' }),
    },
  ],
  modelVersion: model,
  ...extra,
})

export function stream(...frames: unknown[]) {
  const bytes = new TextEncoder().encode(
    frames.map((item) => `data: ${JSON.stringify(item)}\r\n\r\n`).join(''),
  )

  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 13) controller.enqueue(bytes.slice(i, i + 13))
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
  )
}

export function tool(name: string, run: NativeTool['run'], consentRequired = false): NativeTool {
  return {
    definition: {
      name,
      libraryRevision: '1',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      output: 'text',
      outputSchema: { type: 'string', maxLength: 100 },
      consentRequired,
    },
    run,
  }
}
