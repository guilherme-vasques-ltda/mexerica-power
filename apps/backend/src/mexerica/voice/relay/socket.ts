import { bodyLimit } from 'hono/body-limit'
import { upgradeWebSocket } from 'hono/bun'
import { createMiddleware } from 'hono/factory'

import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { isShuttingDown } from '@/lib/lifecycle'
import { logEvent } from '@/lib/observability'
import { sessionIsLive } from '@/mexerica/session-tunnels'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { voiceCapabilities } from '../capabilities'
import { listRealtimeModels } from '../realtime'

import { RelayCall } from './call'
import { RelaySlots } from './limits'
import { RELAY_AUDIO, RELAY_PROTOCOL, RELAY_RATE } from './protocol'
import { conversationBridge, guarded } from './chat'
import { LiveOperator } from './operator'
import { callRequest, endReasonOf, instructions, operatorInstructions, sameTeam } from './requests'
import { openAIRouter } from './router'
import { startGeminiLive } from './upstream/gemini-live'
import { startOpenAILive } from './upstream/openai-live'

import type { VoiceProvider } from '../capabilities'
import type { VoiceRouteDeps } from '../routes'
import type { CallSummary } from './call'
import type { ChatBridge } from './chat'
import type { CallTicket } from './limits'
import type { UpstreamListener } from './upstream/types'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'
import type { WSContext } from 'hono/ws'

/** Live calls one person may open per hour, each billed to their own key. */
export const VOICE_RELAY_CALLS_PER_HOUR = 60
const HOUR_MS = 60 * 60 * 1000
const CALL_REQUEST_MAX_BYTES = 4 * 1024

type AuthContext = Context<{ Variables: AuthVariables }>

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
  log: (entry: CallSummary & { callId: string; provider: VoiceProvider; model: string }) => void
  /** The places for calls; a test passes its own to watch them. */
  slots?: RelaySlots
  /** How a GPT-Live call reaches the conversation; a test passes a double. */
  chat: (call: { userId: string; sessionId: string; teamId?: string }) => ChatBridge
  /** Whether the sign-in the call was opened with is still live: not revoked, not expired. */
  signedIn: (userId: string, signInId: string) => Promise<boolean>
}

const defaultRelayDeps: RelayDeps = {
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
  log: (entry) => {
    logEvent('info', 'mexerica.voice.relay.call_ended', entry)
  },
}

const callBodyLimit = bodyLimit({
  maxSize: CALL_REQUEST_MAX_BYTES,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'The call request is too large')
  },
})

/**
 * Live calls carried by the server: `POST /relay/calls` keeps a place and `GET
 * /relay/calls/:id/socket` connects the app to it. Mounted behind the voice routes' sign-in and
 * consent checks; an account being deleted is refused on both. The key stays on the server.
 */
export function mountRelayRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  settings: MexericaVoiceSettings,
  deps: VoiceRouteDeps & { relay?: Partial<RelayDeps> },
) {
  const relay: RelayDeps = { ...defaultRelayDeps, ...deps.relay }
  const slots =
    relay.slots ??
    new RelaySlots(() => ({
      maxCalls: settings.maxCalls,
      maxCallsPerPerson: settings.maxCallsPerPerson,
    }))
  const relayOn = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!settings.enabled || !settings.realtime || settings.maxCalls < 1)
      throw new AppError(404, 'not_found', 'Live calls are not available')
    const userId = c.get('userId')

    if (await deps.deletionPending(userId)) {
      await deps.removeAll(userId)
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    }
    await next()
  })
  const savedKey = async (userId: string, provider: VoiceProvider) => {
    const stored = await deps.store.get(userId, provider)

    if (stored?.status !== 'ok')
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')

    return stored
  }

  app.post('/relay/calls', relayOn, callBodyLimit, async (c) => {
    if (relay.shuttingDown())
      throw new AppError(503, 'voice_relay_busy', 'The server has no room for another call')
    const userId = c.get('userId')
    const offered = voiceCapabilities(settings, deps.implemented, deps.now())?.relay?.providers
    const choice = callRequest(await c.req.json().catch(() => null), offered ?? [])

    const teamId = await relay.conversation(c, choice.sessionId)

    await savedKey(userId, choice.provider)
    const ticket = slots.open({ ...choice, userId, ...(teamId ? { teamId } : {}) })

    if (!(await deps.store.reserve(`relay-call:${userId}`, VOICE_RELAY_CALLS_PER_HOUR, HOUR_MS))) {
      slots.release(ticket.id)
      throw new AppError(429, 'voice_calls_limited', 'Too many live call requests; try again later')
    }

    return c.json({
      call: {
        id: ticket.id,
        protocol: RELAY_PROTOCOL,
        audio: RELAY_AUDIO,
        limits: { maxCallSeconds: settings.maxCallSeconds },
      },
    })
  })

  app.get('/relay/calls/:id/socket', relayOn, async (c) => {
    const userId = c.get('userId')

    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
      throw new AppError(426, 'upgrade_required', 'Connect with a WebSocket')
    const ticket = slots.take(c.req.param('id'), userId)

    if (!ticket) throw new AppError(404, 'voice_call_not_found', 'This call is not open')
    try {
      await relay.conversation(c, ticket.sessionId, ticket)
      const stored = await savedKey(userId, ticket.provider)
      const key = deps.sealer.open(stored.secret)
      const markInvalid = async (error: unknown) => {
        if ((error as { code?: unknown }).code === 'voice_key_invalid')
          await deps.store.mark(userId, ticket.provider, stored.revision, 'invalid', deps.now())
        throw error
      }
      const check = () =>
        listRealtimeModels(ticket.provider, key, deps.upstream, deps.now()).catch(markInvalid)
      const consent = c.req.header('x-nuphos-ai-consent-version')
      const signInId = c.get('sessionId')
      const signedIn = () => (signInId ? relay.signedIn(userId, signInId) : Promise.resolve(false))
      const allowed = async () =>
        (await deps.consented(userId, consent)) &&
        !(await deps.deletionPending(userId)) &&
        (await signedIn())
      const mayUse = async () =>
        (await signedIn()) &&
        relay.conversation(c, ticket.sessionId, ticket).then(
          () => true,
          () => false,
        )
      const response = await upgradeWebSocket(c, callEvents(ticket, key, check, allowed, mayUse))

      if (!response) slots.release(ticket.id)

      return response
    } catch (error) {
      slots.release(ticket.id)
      throw error
    }
  })

  function callEvents(
    ticket: CallTicket,
    key: string,
    check: () => Promise<unknown>,
    allowed: () => Promise<boolean>,
    mayUse: () => Promise<boolean>,
  ) {
    let call: RelayCall | undefined
    const operator =
      ticket.provider === 'openai'
        ? new LiveOperator({
            chat: guarded(relay.chat(ticket), mayUse, () => call?.end('consent')),
            router: openAIRouter(key, deps.upstream),
            owner: { userId: ticket.userId, sessionId: ticket.sessionId },
            language: ticket.language,
            card: (card) => call?.send({ type: 'card', ...card }),
            end: (reason) => call?.end(reason),
          })
        : undefined
    const connect = (onEvent: UpstreamListener, signal: AbortSignal) =>
      ticket.provider === 'google'
        ? startGeminiLive({
            key,
            model: ticket.model,
            voice: ticket.voice,
            languageCode: ticket.language,
            inputRate: RELAY_RATE,
            instruction: instructions(ticket.language),
            onEvent,
            open: deps.openProviderSocket,
            signal,
          })
        : startOpenAILive({
            key,
            model: ticket.model,
            voice: ticket.voice,
            instructions: operatorInstructions(ticket.language),
            onEvent,
            open: deps.openProviderSocket,
            signal,
          }).then((upstream) => {
            if (upstream.tell) operator?.attach(upstream.tell.bind(upstream))

            return upstream
          })

    return {
      onOpen: (_event: Event, ws: WSContext) => {
        call = new RelayCall({
          socket: {
            send: (data) => {
              ws.send(data as string | Uint8Array<ArrayBuffer>)
            },
            close: (code, reason) => {
              ws.close(code, reason)
            },
            bufferedAmount: () =>
              (ws.raw as { getBufferedAmount?: () => number } | undefined)?.getBufferedAmount?.() ??
              0,
          },
          maxCallSeconds: settings.maxCallSeconds,
          connect,
          failed: (error) => endReasonOf(error, check),
          onEnd: (summary) => {
            operator?.close()
            slots.release(ticket.id)
            relay.log({
              ...summary,
              callId: ticket.id,
              provider: ticket.provider,
              model: ticket.model,
            })
          },
          shuttingDown: relay.shuttingDown,
          allowed,
          ...(operator ? { watch: operator } : {}),
        })
        void call.open()
      },
      onMessage: (event: MessageEvent) => {
        call?.receive(event.data)
      },
      onClose: () => {
        if (call) call.appGone()
        else slots.release(ticket.id)
      },
    }
  }
}
