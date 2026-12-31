// Why a Capy read failed, as one word from a closed list, and the bridge's error reply (MEP-2672).
import { AppError } from '@/lib/errors'

import { AgentApiError } from './agent-clients'
import { BellSetupError } from './bell'
import { CapyFileError } from './personal-capy-files'

import type { Context } from 'hono'

const reasons = [
  'key_refused',
  'no_access',
  'captain_gone',
  'connection_changed',
  'rate_limited',
  'unreachable',
] as const

export type CapyReason = (typeof reasons)[number]

function reasonOf(error: unknown): CapyReason | undefined {
  if (error instanceof AgentApiError) {
    if (error.status === 429) return 'rate_limited'

    return error.kind === 'unavailable' ? 'unreachable' : undefined
  }
  if (!(error instanceof AppError)) return
  // Saved under another server's encryption key: only pasting it again helps.
  if (error.code === 'credential_key_mismatch') return 'key_refused'
  const sent = (error.details as { reason?: unknown } | undefined)?.reason

  return reasons.find((reason) => reason === sent)
}

export function bridgeError(error: Error, c: Context) {
  c.header('Cache-Control', 'no-store')
  // A refused save keeps its own code and words, and shows at most the file as it is now.
  if (error instanceof CapyFileError) {
    const file = (error.details as { file?: unknown } | undefined)?.file
    const shown = file ? { details: { file } } : {}

    return c.json({ error: { code: error.code, message: error.message, ...shown } }, error.status)
  }
  const message = error instanceof BellSetupError ? error.message : 'Operação indisponível.'
  const reason = reasonOf(error)
  const details = reason ? { details: { reason } } : {}

  if (error instanceof BellSetupError || (error instanceof AppError && error.status < 500))
    return c.json({ error: { code: error.code, message, ...details } }, error.status)

  return c.json({ error: { code: 'bridge_temporary', message, ...details } }, 503)
}
