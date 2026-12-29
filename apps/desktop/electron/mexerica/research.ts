import { readOffer, voiceRequest } from './voice-request.ts'

/** What the app may ask of research (MEP-1598): read, or change one thing at a time. */
export type ResearchOp =
  | { kind: 'correction'; request: unknown }
  | { kind: 'offer' }
  | { kind: 'state' }
  | { kind: 'active'; service: string | null }
  | { kind: 'saveKey'; service: string; key: string }
  | { kind: 'testKey' | 'removeKey'; service: string }
  | { kind: 'bot'; botId: string; services: Record<string, boolean> }

const ROOT = '/mexerica-research'
const keyPath = (service: string) => `${ROOT}/keys/${encodeURIComponent(service)}`

async function offer(): Promise<unknown> {
  const { status, text } = await readOffer(`${ROOT}/capabilities`)

  if (status === 403 || status === 404) return null
  if (status !== 200) throw new Error('Could not read the research offer')

  return JSON.parse(text)
}

function ask(op: Exclude<ResearchOp, { kind: 'offer' }>): Promise<unknown> {
  switch (op.kind) {
    case 'active':
      return voiceRequest('PUT', `${ROOT}/active`, { service: op.service }, 200)
    case 'saveKey':
      return voiceRequest('PUT', keyPath(op.service), { key: op.key }, 200)
    case 'testKey':
      return voiceRequest('POST', `${keyPath(op.service)}/test`, undefined, 200)
    case 'removeKey':
      return voiceRequest('DELETE', keyPath(op.service), undefined, 200)
    case 'bot':
      return voiceRequest(
        'PUT',
        `${ROOT}/bots/${encodeURIComponent(op.botId)}`,
        { services: op.services },
        200,
      )
    case 'correction':
      return voiceRequest('POST', `${ROOT}/corrections`, op.request, 200)
    case 'state':
      return voiceRequest('GET', ROOT, undefined, 200)
  }
}

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const researchChannels = {
  'mexerica:research': (_e: unknown, op: ResearchOp) => (op.kind === 'offer' ? offer() : ask(op)),
}
