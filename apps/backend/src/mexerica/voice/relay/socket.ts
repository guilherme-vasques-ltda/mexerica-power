import { upgradeWebSocket } from 'hono/bun'
import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'
import { consentVersionHeader } from '@/lib/identity/ai-consent'

import { voiceCapabilities } from '../capabilities'
import { holdLiveCall } from '../live-calls'
import { listRealtimeModels } from '../realtime'
import { withDelivery } from '../voice-tuning'

import { withDelegateCard } from './berga-delegate-voice'
import { bergaDriveOfCall } from './berga-drive-call'
import { botCallSettings } from './bot-call-settings'
import { RelayCall } from './call'
import { guarded } from './chat'
import { silenceFor, watchAll } from './ending'
import { geminiBotAllowed, mountGeminiBot, reachesBot } from './gemini-bot'
import { mountGeminiTerms, requireGeminiTerms } from './gemini-terms'
import { RelaySlots } from './limits'
import { LiveOperator } from './operator'
import { RELAY_AUDIO, RELAY_PROTOCOL, RELAY_RATE } from './protocol'
import { defaultRelayDeps, watchSignIn } from './relay-deps'
import {
  callBodyLimit,
  endReasonOf,
  geminiOperatorInstructions,
  instructions,
  operatorInstructions,
  relayProvider,
  relayProviderGate,
} from './requests'
import { openAIRouter, voiceRouter } from './router'
import { startGeminiLive } from './upstream/gemini-live'
import { startOpenAILive } from './upstream/openai-live'

import type { VoiceProvider } from '../capabilities'
import type { VoiceRouteDeps } from '../routes'
import type { CallTicket } from './limits'
import type { RelayDeps } from './relay-deps'
import type { Upstream, UpstreamListener } from './upstream/types'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthVariables } from '@/middleware/auth'
import type { ServerWebSocket } from 'bun'
import type { Hono } from 'hono'
import type { WSContext } from 'hono/ws'

/** Live calls one person may open per hour, each billed to their own key. */
export const VOICE_RELAY_CALLS_PER_HOUR = 60
const HOUR_MS = 60 * 60 * 1000

export type { RelayDeps } from './relay-deps'

/** Reserves calls and upgrades sockets behind sign-in, consent and deletion checks. */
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

  const providers = () => voiceCapabilities(settings, deps.implemented)?.relay?.providers ?? []
  const botSettings = botCallSettings(settings, deps, providers)
  const geminiOn = relayProviderGate('google', providers, relayOn)

  mountGeminiTerms(app, geminiOn, relay.terms)
  mountGeminiBot(app, geminiOn, relay.geminiBot, settings.geminiBot === true)
  app.post('/relay/calls', relayOn, callBodyLimit, async (c) => {
    if (relay.shuttingDown())
      throw new AppError(503, 'voice_relay_busy', 'The server has no room for another call')
    const userId = c.get('userId')
    const choice = await botSettings.request(c)

    if (choice.provider === 'google') await requireGeminiTerms(relay.terms, userId)
    const teamId = await relay.conversation(c, choice.sessionId)
    const gemini = settings.geminiBot === true && choice.provider === 'google'
    const bot = gemini && (await geminiBotAllowed(relay.geminiBot, userId))

    await savedKey(userId, choice.provider)
    const ticket = slots.open({
      ...choice,
      userId,
      ...(teamId ? { teamId } : {}),
      ...(bot ? { bot } : {}),
    })

    if (!(await deps.store.reserve(`relay-call:${userId}`, VOICE_RELAY_CALLS_PER_HOUR, HOUR_MS))) {
      slots.release(ticket.id)
      throw new AppError(429, 'voice_calls_limited', 'Too many live call requests; try again later')
    }

    return c.json({
      call: {
        id: ticket.id,
        protocol: RELAY_PROTOCOL,
        audio: RELAY_AUDIO,
        limits: { maxCallSeconds: settings.maxCallSeconds, silenceSeconds: ticket.silenceSeconds },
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
      relayProvider(ticket.provider, providers())
      await relay.conversation(c, ticket.sessionId, ticket)
      await botSettings.confirm(c, ticket)
      const stored = await savedKey(userId, ticket.provider)
      const key = deps.sealer.open(stored.secret)
      const markInvalid = async (error: unknown) => {
        if ((error as { code?: unknown }).code === 'voice_key_invalid')
          await deps.store.mark(userId, ticket.provider, stored.revision, 'invalid', deps.now())
        throw error
      }
      const check = () =>
        listRealtimeModels(ticket.provider, key, deps.upstream, deps.now()).catch(markInvalid)
      const consent = consentVersionHeader((n) => c.req.header(n))
      const signInId = c.get('sessionId')
      const signedIn = () => (signInId ? relay.signedIn(userId, signInId) : Promise.resolve(false))
      const allowed = async () =>
        (await deps.consented(userId, consent)) &&
        !(await deps.deletionPending(userId)) &&
        (await signedIn())
      const mayUse = async () =>
        (await allowed()) &&
        (await reachesBot(relay.geminiBot, ticket)) &&
        relay.conversation(c, ticket.sessionId, ticket).then(
          () => true,
          () => false,
        )
      const response = await upgradeWebSocket(
        c,
        callEvents(ticket, key, check, allowed, mayUse, signInId),
      )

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
    signInId: string | undefined,
  ) {
    let call: RelayCall | undefined
    let releaseSignIn = () => {}
    let releaseLive = () => {}
    let over = false
    const gemini = ticket.provider === 'google'
    const drive = bergaDriveOfCall(ticket, settings, { ...relay, store: deps.drive, now: deps.now })
    const operator =
      !gemini || ticket.bot
        ? new LiveOperator({
            chat: guarded(withDelegateCard(relay.chat(ticket), ticket), mayUse, () =>
              call?.end('consent'),
            ),
            router: gemini ? voiceRouter : openAIRouter(key, deps.upstream),
            // Gemini gives no word times: a request needs no proven end, and voice allows no card.
            ...(gemini ? { wordTimes: false as const } : {}),
            owner: { userId: ticket.userId, sessionId: ticket.sessionId },
            language: ticket.language,
            card: (card) => call?.send({ type: 'card', ...card }),
            end: (reason) => call?.end(reason),
          })
        : undefined
    const silence = silenceFor(
      ticket.silenceSeconds,
      () => call,
      () => operator?.busy() ?? false,
    )
    const attach = (upstream: Upstream) => {
      if (upstream.tell) operator?.attach(upstream.tell.bind(upstream))

      return upstream
    }
    const connect = (onEvent: UpstreamListener, signal: AbortSignal) =>
      ticket.provider === 'google'
        ? startGeminiLive({
            key,
            model: ticket.model,
            voice: ticket.voice,
            languageCode: ticket.language,
            inputRate: RELAY_RATE,
            instruction: (ticket.bot ? geminiOperatorInstructions : instructions)(ticket.language),
            functions: ticket.bot,
            onEvent,
            open: deps.openProviderSocket,
            signal,
          }).then(attach)
        : startOpenAILive({
            key,
            model: ticket.model,
            voice: ticket.voice,
            instructions: withDelivery(operatorInstructions(ticket.language), ticket.delivery),
            onEvent,
            open: deps.openProviderSocket,
            signal,
          }).then(attach)

    return {
      onOpen: (_event: Event, ws: WSContext) => {
        const raw = ws.raw as ServerWebSocket<unknown>

        call = new RelayCall({
          socket: {
            send: (data) => raw.send(data) !== 0,
            close: (code, reason) => {
              operator?.close()
              ws.close(code, reason)
            },
            bufferedAmount: () =>
              (ws.raw as { getBufferedAmount?: () => number } | undefined)?.getBufferedAmount?.() ??
              0,
          },
          maxCallSeconds: settings.maxCallSeconds,
          connect,
          failed: (error) => endReasonOf(error, check),
          onEnd: (summary, audio) => {
            over = true
            releaseSignIn()
            releaseLive()
            void drive.end()
            slots.release(ticket.id)
            relay.log({
              ...summary,
              ...audio,
              callId: ticket.id,
              provider: ticket.provider,
              model: ticket.model,
            })
            void relay.meter?.(ticket, summary)
          },
          shuttingDown: relay.shuttingDown,
          allowed,
          silenceSeconds: ticket.silenceSeconds,
          watch: operator ? watchAll(operator, silence) : silence,
        })
        releaseLive = holdLiveCall(ticket.userId, () => call?.end('consent'))
        releaseSignIn = watchSignIn(relay, ticket.userId, signInId, (reason) => call?.end(reason))
        void allowed().then(
          (ok) => {
            if (!ok) call?.end('consent')
            else if (!over) void drive.take().then(() => (over ? undefined : call?.open()))
          },
          () => call?.end('consent'),
        )
      },
      onMessage: (event: MessageEvent) => {
        call?.receive(event.data)
      },
      onClose: () => {
        releaseSignIn()
        releaseLive()
        if (call) call.appGone()
        else slots.release(ticket.id)
      },
    }
  }
}
