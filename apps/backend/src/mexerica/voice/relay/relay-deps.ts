import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { callsEnding } from '@/mexerica/calm-shutdown/calls'
import { meterVoiceCall } from '@/mexerica/metering/sources'
import { canSeeProject } from '@/mexerica/projects/access'
import { mongoProjectStore } from '@/mexerica/projects/store'
import { guardSessionTunnel, sessionIsLive } from '@/mexerica/session-tunnels'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { voiceApp } from './app-side'
import { conversationBridge } from './chat'
import { mongoGeminiBotStore } from './gemini-bot'
import { mongoGeminiTermsStore } from './gemini-terms'
import { callPersona } from './persona'
import { sameTeam } from './requests'

import type { VoiceProvider } from '../capabilities'
import type { VoiceKeyStore } from '../keys'
import type { AsPerson } from './ask'
import type { Dispatch } from '@/mexerica/chat-settings/outcome'
import type { CallSummary } from './call'
import type { CallAudioEvidence } from './call-audio'
import type { CallTimings } from './call-timings'
import type { ChatBridge, VoiceCall } from './chat'
import type { GeminiBotStore } from './gemini-bot'
import type { GeminiTermsStore } from './gemini-terms'
import type { CallTicket, RelaySlots } from './limits'
import type { Persona } from './persona'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type { SessionTunnelEnd } from '@/mexerica/session-tunnels'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** What the relay routes reach outside the call: injected, so tests pass doubles. */

export type AuthContext = Context<{ Variables: AuthVariables }>

type CallDestination = { teamId?: string; projectId?: string; destination?: string }

export type RelayDeps = {
  /**
   * Refuses unless the person owns the conversation and may write in it; answers the team it was
   * checked in. The socket checks again with the team the call was opened in, and so does every
   * read and write of the conversation during the call.
   */
  conversation: (
    c: AuthContext,
    sessionId: string,
    opened?: Pick<CallTicket, 'sessionId' | 'teamId' | 'projectId'>,
  ) => Promise<CallDestination>
  shuttingDown: () => boolean
  /** One line per call: ids, counts, durations and codes, never words, audio or a key. */
  log: (
    entry: CallSummary &
      CallAudioEvidence &
      Partial<ReturnType<CallTimings['summary']>> & {
        callId: string
        provider: VoiceProvider
        model: string
      },
  ) => void
  /** Keeps each ended call in the usage record; it never throws. */
  meter?: (ticket: CallTicket, summary: CallSummary) => Promise<void>
  /** The places for calls; a test passes its own to watch them. */
  slots?: RelaySlots
  /** How a GPT-Live call reaches the conversation; a test passes a double. */
  chat: (call: VoiceCall, asPerson: AsPerson) => ChatBridge
  /** The app's own routes, called with the sign-in the call was opened with. */
  dispatch: Dispatch
  /** Whether the sign-in the call was opened with is still live: not revoked, not expired. */
  signedIn: (userId: string, signInId: string) => Promise<boolean>
  /** Where sign-in revocations arrive, and how often a call confirms its sign-in; tests pass their own. */
  tunnel: { bus?: TunnelBus; recheckMs?: number; maxUnverifiedMs?: number }
  /** Each person's acceptance of Google's terms, asked before a Gemini call. */
  terms: GeminiTermsStore
  /** Each person's choice to let a Gemini call reach their Bot. */
  geminiBot: GeminiBotStore
  /** Who the Bot of the call is, for the voice to speak as it. */
  persona: (call: VoiceCall) => Promise<Persona | null>
}

/** One route of the app, as the person of this request: what their own button would call. */
export function asPersonOf(c: AuthContext, dispatch: Dispatch, teamId?: string): AsPerson {
  const headers = new Headers({ 'Content-Type': 'application/json' })

  for (const name of ['Authorization', 'X-Atlas-Client', 'X-Atlas-Locale']) {
    const value = c.req.header(name)

    if (value) headers.set(name, value)
  }

  return async (path, body) => {
    const at = teamId ? `${path}${path.includes('?') ? '&' : '?'}teamId=${teamId}` : path

    return (await dispatch(at, { method: 'POST', headers, body: JSON.stringify(body) })).ok
  }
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

    const projectId = conversation.mexericaProjectId
    const inaccessible = () => new AppError(404, 'not_found', 'Conversation not found')

    if (opened?.sessionId === sessionId && opened.projectId !== projectId) throw inaccessible()
    const project = teamId && projectId ? await mongoProjectStore.get(teamId, projectId) : null

    if (projectId && (!project || !canSeeProject(project, userId))) throw inaccessible()

    return { teamId, projectId, destination: (project?.name || conversation.title)?.slice(0, 200) }
  },
  shuttingDown: callsEnding,
  chat: conversationBridge,
  dispatch: (path, init) => voiceApp().dispatch(path, init),
  signedIn: sessionIsLive,
  tunnel: {},
  terms: mongoGeminiTermsStore(),
  geminiBot: mongoGeminiBotStore(),
  persona: callPersona,
  log: (entry) => {
    logEvent('info', 'mexerica.voice.relay.call_ended', entry)
  },
  meter: (ticket, summary) => meterVoiceCall(ticket, summary, new Date()),
}

/** A receipt read or deletion may not fall back to personal scope or reveal another owner's chat. */
export async function voiceReceiptScope(c: AuthContext, sessionId: string) {
  const { teamId, projectId } = await defaultRelayDeps
    .conversation(c, sessionId)
    .catch((error: unknown) => {
      if (error instanceof AppError && error.status === 403)
        throw new AppError(404, 'not_found', 'Conversation not found')
      throw error
    })
  const expectedTeam = readTeamIdCandidate(c)

  if (expectedTeam && teamId !== expectedTeam)
    throw new AppError(404, 'not_found', 'Conversation not found')

  return { sessionId, teamId, projectId, userId: c.get('userId') }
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

/** The person's working key for this provider, or a refusal that asks for one. */
export async function savedKey(store: VoiceKeyStore, userId: string, provider: VoiceProvider) {
  const stored = await store.get(userId, provider)

  if (stored?.status !== 'ok')
    throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')

  return stored
}
