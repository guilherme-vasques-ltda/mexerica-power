import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logEvent } from '@/lib/observability'
import { isBergaSession } from '@/mexerica/berga/marker'
import { meterVoiceCall } from '@/mexerica/metering/sources'
import { guardSessionTunnel, sessionIsLive } from '@/mexerica/session-tunnels'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { conversationBridge } from './chat'
import { mongoGeminiBotStore } from './gemini-bot'
import { mongoGeminiTermsStore } from './gemini-terms'
import { sameTeam } from './requests'

import type { VoiceProvider } from '../capabilities'
import type { CallSummary } from './call'
import type { CallAudioEvidence } from './call-audio'
import type { ChatBridge, VoiceCall } from './chat'
import type { GeminiBotStore } from './gemini-bot'
import type { GeminiTermsStore } from './gemini-terms'
import type { CallTicket, RelaySlots } from './limits'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type { SessionTunnelEnd } from '@/mexerica/session-tunnels'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** What the relay routes reach outside the call: injected, so tests pass doubles. */

export type AuthContext = Context<{ Variables: AuthVariables }>

/** The team a request is made in, checked: the person is a member of it. */
export const requestTeam = (c: AuthContext) => resolveVerifiedTeamId(c, readTeamIdCandidate(c))

export type RelayDeps = {
  /**
   * Refuses unless the person owns the conversation and may write in it; answers the team it was
   * checked in. The socket checks again with the team the call was opened in, and so does every
   * read and write of the conversation during the call.
   */
  conversation: (
    c: AuthContext,
    sessionId: string,
    opened?: { teamId?: string },
  ) => Promise<string | undefined>
  shuttingDown: () => boolean
  /** One line per call: ids, counts, durations and codes, never words, audio or a key. */
  log: (
    entry: CallSummary &
      CallAudioEvidence & { callId: string; provider: VoiceProvider; model: string },
  ) => void
  /** Keeps each ended call in the usage record; it never throws. */
  meter?: (ticket: CallTicket, summary: CallSummary) => Promise<void>
  /** The places for calls; a test passes its own to watch them. */
  slots?: RelaySlots
  /** How a GPT-Live call reaches the conversation; a test passes a double. */
  chat: (call: VoiceCall) => ChatBridge
  /** Whether the sign-in the call was opened with is still live: not revoked, not expired. */
  signedIn: (userId: string, signInId: string) => Promise<boolean>
  /** Where sign-in revocations arrive, and how often a call confirms its sign-in; tests pass their own. */
  tunnel: { bus?: TunnelBus; recheckMs?: number; maxUnverifiedMs?: number }
  /** Each person's acceptance of Google's terms, asked before a Gemini call. */
  terms: GeminiTermsStore
  /** Each person's choice to let a Gemini call reach their Bot. */
  geminiBot: GeminiBotStore
  /** Whether a conversation is the Berga's own. */
  isBerga: (sessionId: string) => Promise<boolean>
}

export const defaultRelayDeps: RelayDeps = {
  conversation: async (c, sessionId, opened) => {
    const userId = c.get('userId')
    const teamId = await resolveVerifiedTeamId(c, opened ? opened.teamId : readTeamIdCandidate(c))
    const conversation = await getReadableConversation(sessionId, userId, teamId)

    if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
    sameTeam(conversation.teamId ?? undefined, teamId, opened)
    if (conversation.userId !== userId || !(await canReplyIn(conversation, userId)))
      throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')

    return teamId
  },
  shuttingDown: isShuttingDown,
  chat: conversationBridge,
  signedIn: sessionIsLive,
  tunnel: {},
  terms: mongoGeminiTermsStore(),
  geminiBot: mongoGeminiBotStore(),
  isBerga: isBergaSession,
  log: (entry) => {
    logEvent('info', 'mexerica.voice.relay.call_ended', entry)
  },
  meter: (ticket, summary) => meterVoiceCall(ticket, summary, new Date()),
}

/**
 * Watches the sign-in a call was opened with, as a runtime tunnel does: a revocation ends the call
 * at once as 'consent', and a sign-in not confirmed for too long ends it as 'server', to call again.
 * Without a sign-in id the call ends. The returned release stops watching.
 */
export function watchSignIn(
  relay: Pick<RelayDeps, 'signedIn' | 'tunnel'>,
  userId: string,
  signInId: string | undefined,
  end: (reason: 'consent' | 'server') => void,
): () => void {
  const opening = new AbortController()
  const ended = (reason: SessionTunnelEnd) => {
    end(reason === 'revoked' ? 'consent' : 'server')
  }

  if (!signInId) end('consent')
  else
    void guardSessionTunnel(userId, signInId, ended, {
      ...relay.tunnel,
      isLive: relay.signedIn,
      signal: opening.signal,
    }).then(
      ({ live, reason }) => {
        if (!live && !opening.signal.aborted) ended(reason ?? 'revoked')
      },
      () => {
        end('server')
      },
    )

  return () => {
    opening.abort()
  }
}
