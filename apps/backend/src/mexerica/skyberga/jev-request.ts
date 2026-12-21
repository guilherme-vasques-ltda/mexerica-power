// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isAction,
  isExecutionMode,
  isSkybergaGrant,
} from '../../../../../packages/skyberga/src/v1.2.ts'
import type { Action, Risk, SkybergaGrant } from '../../../../../packages/skyberga/src/v1.2.ts'

export const MAX_BYTES = 32 * 1024
export const abstain = 'none'

type Candidate = { id: string; role: string; label: string; description: string; title: string }
export type DecisionRequest = {
  grant: SkybergaGrant
  requestId: string
  action: Action
  consent: boolean
  floor: Risk
  role: string
  label: string
  candidates: Candidate[]
}
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v)
const field = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length <= 160 &&
  Array.from(v).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
const role = (v: unknown): v is string =>
  typeof v === 'string' && /^AX[A-Za-z]{1,48}$/.test(v) && v !== 'AXSecureTextField'

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  )
}
function candidate(v: unknown): v is Candidate {
  return (
    record(v, ['id', 'role', 'label', 'description', 'title']) &&
    id(v.id) &&
    v.id !== abstain &&
    role(v.role) &&
    field(v.label) &&
    field(v.description) &&
    field(v.title)
  )
}
export function valid(v: unknown): v is DecisionRequest {
  return (
    record(v, [
      'grant',
      'requestId',
      'action',
      'consent',
      'floor',
      'role',
      'label',
      'candidates',
    ]) &&
    isSkybergaGrant(v.grant) &&
    id(v.requestId) &&
    isAction(v.action) &&
    (isExecutionMode(v.grant.mode) || v.action === 'show' || v.action === 'get_browser_state') &&
    typeof v.consent === 'boolean' &&
    (v.floor === 'allow' || v.floor === 'approval' || v.floor === 'deny') &&
    role(v.role) &&
    field(v.label) &&
    Array.isArray(v.candidates) &&
    v.candidates.length >= 2 &&
    v.candidates.length <= 15 &&
    v.candidates.every(candidate) &&
    new Set(v.candidates.map((c) => c.id)).size === v.candidates.length
  )
}
export async function read(
  request: Pick<Request, 'headers' | 'body'>,
  maxBytes = MAX_BYTES,
): Promise<unknown> {
  const size = request.headers.get('content-length')

  if (size !== null && Number(size) > maxBytes) throw new RangeError('JSON payload too large')
  if (!request.body) throw new SyntaxError('Missing JSON payload')
  const reader = request.body.getReader()
  const pieces: Uint8Array[] = []
  let bytes = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      if (!(value instanceof Uint8Array)) throw new TypeError('Invalid JSON payload chunk')
      bytes += value.byteLength
      if (bytes > maxBytes) throw new RangeError('JSON payload too large')
      pieces.push(value)
    }

    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(pieces)))
  } finally {
    void reader.cancel().catch(() => undefined)
  }
}
