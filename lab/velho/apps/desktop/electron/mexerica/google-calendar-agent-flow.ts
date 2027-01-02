import {
  isGoogleAuthorizeUrl,
  newInitiator,
  parseGoogleCalendarAccount,
} from '../../shared/mexerica/google-calendar.ts'
import { record } from '../../shared/mexerica/json-shape.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { appCallbackUrl } from './app-callback.ts'

import type { GoogleCalendarAgentReturn } from '../../shared/mexerica/google-calendar.ts'
import type { SignedIn } from '../account-request.ts'

const HOST = 'google-calendar-agent-callback'
const MAX_AGE_MS = 10 * 60 * 1000

export const isGoogleCalendarAgentUrl = (raw: string) => appCallbackUrl(raw, HOST) !== null

type Target = { teamId: string; accountId: string }
type Pending = Target & {
  signed: SignedIn
  initiator: string
  state: string
  expiresAt: number
}

type AgentFlowDeps = {
  signedIn: () => Promise<SignedIn>
  post: (
    target: Target,
    action: 'start' | 'complete',
    body: { initiator: string; state?: string; code?: string },
    signed: SignedIn,
  ) => Promise<unknown>
  now?: () => number
}

function callbackResult(raw: string): { error: string } | { state: string; code: string } | null {
  const params = appCallbackUrl(raw, HOST)?.searchParams

  if (!params) return null
  const states = params.getAll('state')
  const codes = params.getAll('code')
  const errors = params.getAll('error')
  const state = states[0]
  const code = codes[0]

  if (errors.length === 1 && states.length === 0 && codes.length === 0)
    return { error: errors[0] === 'access_denied' ? 'access_denied' : 'complete_failed' }
  if (!errors.length && states.length === 1 && state && codes.length === 1 && code)
    return { state, code }

  return null
}

export function createCalendarAgentFlow(deps: AgentFlowDeps) {
  const now = deps.now ?? Date.now
  let pending: Pending | undefined
  let sequence = 0

  return {
    async start(target: Target) {
      const attempt = ++sequence

      pending = undefined
      const signed = await deps.signedIn()
      const initiator = newInitiator()
      const started = record(await deps.post(target, 'start', { initiator }, signed))
      const url = started?.authorizeUrl
      const expiresAt = typeof started?.expiresAt === 'string' ? Date.parse(started.expiresAt) : NaN
      const states = isGoogleAuthorizeUrl(url) ? new URL(url).searchParams.getAll('state') : []
      const state = states.length === 1 ? states[0] : undefined
      const time = now()

      if (attempt !== sequence || signed.signal.aborted)
        throw new Error('Sign-in is no longer current.')
      if (!isGoogleAuthorizeUrl(url) || !state || !Number.isFinite(expiresAt) || expiresAt <= time)
        throw new Error('The server sent a reply the app does not understand.')
      pending = {
        ...target,
        signed,
        initiator,
        state,
        expiresAt: Math.min(expiresAt, time + MAX_AGE_MS),
      }

      return url
    },
    async complete(raw: string): Promise<GoogleCalendarAgentReturn | null> {
      const result = callbackResult(raw)
      const entry = pending

      if (!entry || !result) return null
      if (entry.signed.signal.aborted || entry.expiresAt <= now()) {
        pending = undefined

        return null
      }
      const { teamId, accountId, signed, initiator } = entry

      if (!('state' in result)) return { teamId, error: result.error }
      const { state, code } = result

      if (state !== entry.state) return null
      pending = undefined
      try {
        const account = parseGoogleCalendarAccount(
          await deps.post({ teamId, accountId }, 'complete', { state, code, initiator }, signed),
        )

        if (signed.signal.aborted) return null

        return account?.id === accountId && account.agentStatus === 'active'
          ? { teamId, authorized: true }
          : { teamId, error: 'complete_failed' }
      } catch (err) {
        return signed.signal.aborted
          ? null
          : { teamId, error: atlasErrorInfo(err).code ?? 'complete_failed' }
      }
    },
    forget(target: Target) {
      if (pending?.teamId === target.teamId && pending.accountId === target.accountId)
        pending = undefined
    },
  }
}
