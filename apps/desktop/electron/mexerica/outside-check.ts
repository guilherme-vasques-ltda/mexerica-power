import { readOffer, voiceRequest } from './voice-request.ts'

/** What the app may ask of the check of outside text (MEP-1744): read, or change one thing. */
export type OutsideCheckOp =
  | { kind: 'offer' }
  | { kind: 'state' }
  | { kind: 'enabled'; enabled: boolean }
  | { kind: 'saveKey'; provider: string; key: string }
  | { kind: 'testKey' | 'removeKey'; provider: string }

const ROOT = '/mexerica-outside-check'
const keyPath = (provider: string) => `${ROOT}/keys/${encodeURIComponent(provider)}`

async function offer(): Promise<unknown> {
  const { status, text } = await readOffer(`${ROOT}/capabilities`)

  if (status === 403 || status === 404) return null
  if (status !== 200) throw new Error('Could not read the outside check offer')

  return JSON.parse(text)
}

function ask(op: Exclude<OutsideCheckOp, { kind: 'offer' }>): Promise<unknown> {
  switch (op.kind) {
    case 'enabled':
      return voiceRequest('PUT', ROOT, { enabled: op.enabled }, 200)
    case 'saveKey':
      return voiceRequest('PUT', keyPath(op.provider), { key: op.key }, 200)
    case 'testKey':
      return voiceRequest('POST', `${keyPath(op.provider)}/test`, undefined, 200)
    case 'removeKey':
      return voiceRequest('DELETE', keyPath(op.provider), undefined, 200)
    case 'state':
      return voiceRequest('GET', ROOT, undefined, 200)
  }
}

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const outsideCheckChannels = {
  'mexerica:outsideCheck': (_e: unknown, op: OutsideCheckOp) =>
    op.kind === 'offer' ? offer() : ask(op),
}
