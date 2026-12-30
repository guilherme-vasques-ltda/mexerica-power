import { readOffer, voiceRequest } from './voice-request.ts'

/** What the app may ask of images (MEP-1599): read, or change one thing at a time. */
export type ImageOp =
  | { kind: 'offer' | 'state' | 'testKey' | 'removeKey' }
  | { kind: 'saveKey'; key: string }
  | { kind: 'bot'; botId: string; allowed: boolean }
  | { kind: 'order' | 'cancel'; orderId: string }
  | { kind: 'confirm'; orderId: string; digest: string }
  | { kind: 'grants' }
  | { kind: 'grant'; teamId: string; sessionId: string }
  | { kind: 'setGrant'; teamId: string; sessionId: string; allowed: boolean }
  | { kind: 'batch' | 'refuseBatch'; batchId: string }
  | { kind: 'approveBatch'; batchId: string; digest: string }

const ROOT = '/mexerica-images'
const orderPath = (orderId: string) => `${ROOT}/orders/${encodeURIComponent(orderId)}`

/** Which Bots may send requests of their own to fal.ai on the saved key. */
const GRANTS = '/mexerica-fal/grants'
const grantPath = (op: { teamId: string; sessionId: string }) =>
  `${GRANTS}/${encodeURIComponent(op.teamId)}/${encodeURIComponent(op.sessionId)}`

const batchPath = (batchId: string) => `/mexerica-fal/batches/${encodeURIComponent(batchId)}`

/** Null when the server has none: images switched off or older, or a request not this person's. */
async function readOrNone(path: string): Promise<unknown> {
  const { status, text } = await readOffer(path)

  if (status === 403 || status === 404) return null
  if (status !== 200) throw new Error('Could not read images from the server')

  return JSON.parse(text)
}

function ask(op: ImageOp): Promise<unknown> {
  switch (op.kind) {
    case 'offer':
      return readOrNone(`${ROOT}/capabilities`)
    case 'order':
      return readOrNone(orderPath(op.orderId))
    case 'state':
      return voiceRequest('GET', ROOT, undefined, 200)
    case 'saveKey':
      return voiceRequest('PUT', `${ROOT}/key`, { key: op.key }, 200)
    case 'testKey':
      return voiceRequest('POST', `${ROOT}/key/test`, undefined, 200)
    case 'removeKey':
      return voiceRequest('DELETE', `${ROOT}/key`, undefined, 200)
    case 'bot':
      return voiceRequest(
        'PUT',
        `${ROOT}/bots/${encodeURIComponent(op.botId)}`,
        { allowed: op.allowed },
        200,
      )
    case 'confirm':
      return voiceRequest('POST', `${orderPath(op.orderId)}/confirm`, { digest: op.digest }, 200)
    case 'grants':
      return readOrNone(GRANTS)
    case 'grant':
      return readOrNone(grantPath(op))
    case 'setGrant':
      return voiceRequest('PUT', grantPath(op), { allowed: op.allowed }, 200)
    case 'batch':
      return readOrNone(batchPath(op.batchId))
    case 'approveBatch':
      return voiceRequest('POST', `${batchPath(op.batchId)}/approve`, { digest: op.digest }, 200)
    case 'refuseBatch':
      return voiceRequest('POST', `${batchPath(op.batchId)}/refuse`, undefined, 200)
    case 'cancel':
      return voiceRequest('POST', `${orderPath(op.orderId)}/cancel`, undefined, 200)
  }
}

/** The key goes to the server once, to be checked and sealed there; it never comes back. */
export const imageChannels = {
  'mexerica:images': (_e: unknown, op: ImageOp) => ask(op),
}
