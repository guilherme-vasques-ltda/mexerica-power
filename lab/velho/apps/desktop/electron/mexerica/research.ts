import { readOffer, voiceRequest } from './voice-request.ts'

import type { ResearchOp } from '../../shared/mexerica/research.ts'

export type { ResearchOp } from '../../shared/mexerica/research.ts'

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
    case 'source':
      return voiceRequest(
        'GET',
        `${ROOT}/bots/${encodeURIComponent(op.botId)}/source`,
        undefined,
        200,
      )
    case 'checkSource':
      return voiceRequest(
        'POST',
        `${ROOT}/bots/${encodeURIComponent(op.botId)}/source/check`,
        undefined,
        200,
      )
    case 'saveSource':
      return voiceRequest(
        'PUT',
        `${ROOT}/bots/${encodeURIComponent(op.botId)}/source`,
        { revision: op.revision, source: op.source },
        200,
      )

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
