import { AppError } from '@/lib/errors'
import { consentVersionHeader } from '@/lib/identity/ai-consent'

import { refuseOverCap } from './cost/cap'
import { reserveFailed, reserveView } from './voice-reserve'

import type { AccountReserveEntry } from './reserve-preferences'
import type { VoiceRouteDeps } from './routes'
import type { Upstream } from './keys'
import type { ReserveArea, ReserveEntry, ReserveOffer, ReserveProvider } from './voice-reserve'
import type { AuthedEnv } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

export type ReserveOperationDeps = Pick<
  VoiceRouteDeps,
  'reserveCheck' | 'reserveSession' | 'consented' | 'deletionPending' | 'cost' | 'now'
>

type Operation<A extends ReserveArea> = {
  area: A
  primary: ReserveProvider
  revision?: string
  offer: () => ReserveOffer | undefined
  saved: () => Promise<AccountReserveEntry<A> | null>
  costOn: boolean
}

export async function runReserveOperation<A extends ReserveArea, T>(
  c: Context<AuthedEnv>,
  deps: ReserveOperationDeps,
  use: Operation<A>,
  first: (signal: AbortSignal) => Promise<T>,
  alternate: (
    choice: ReserveEntry<A>['choice'],
    signal: AbortSignal,
    confirm: () => Promise<void>,
  ) => Promise<T>,
) {
  const input = c.req.raw.signal
  const primary = async (signal: AbortSignal) => ({
    value: await first(signal),
    usedReserve: false,
  })

  if (!use.revision || !deps.reserveCheck || !deps.reserveSession) return primary(input)
  const allowed = async () => {
    const entry = await use.saved()
    const saved = entry?.value

    return entry?.revision === use.revision &&
      saved?.primaryProvider === use.primary &&
      reserveView(use.area, saved, use.offer())?.active
      ? saved
      : undefined
  }
  const saved = await allowed()

  if (!saved) return primary(input)
  const signal = AbortSignal.any([input, AbortSignal.timeout(85_000)])
  const proven = await deps.reserveCheck(use.primary, signal)

  signal.throwIfAborted()
  if (!proven) return primary(signal)
  const userId = c.get('userId')
  const signInId = c.get('sessionId')
  const consent = consentVersionHeader((header) => c.req.header(header))
  const confirm = async () => {
    signal.throwIfAborted()
    if (!signInId || !(await deps.reserveSession?.(userId, signInId)))
      throw new AppError(401, 'unauthorized', 'Invalid or expired token')
    if (!(await deps.consented(userId, consent)))
      throw new AppError(
        403,
        'ai_consent_required',
        'Review and accept the current AI data sharing notice in the app before using AI features',
      )
    if (await deps.deletionPending(userId))
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    if (use.costOn && deps.cost) await refuseOverCap(deps.cost, userId, deps.now())
    if (!(await allowed())) throw reserveFailed()
    signal.throwIfAborted()
  }

  await confirm()

  return { value: await alternate(saved.choice, signal, confirm), usedReserve: true }
}

export const meteredVoiceUpstream =
  (upstream: Upstream, accepted: () => void): Upstream =>
  async (url, init) => {
    const response = await upstream(url, init)

    if (response.ok) accepted()

    return response
  }

export function indicateReserve(c: Context<AuthedEnv>) {
  c.header('X-Mexerica-Voice-Reserve', 'used')
  c.header('Access-Control-Expose-Headers', 'X-Mexerica-Voice-Reserve', { append: true })
}
