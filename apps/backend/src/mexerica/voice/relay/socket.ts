import { upgradeWebSocket } from 'hono/bun'
import { createMiddleware } from 'hono/factory'

import { AppError } from '@/lib/errors'
import { consentVersionHeader } from '@/lib/identity/ai-consent'
import { redisEnabled } from '@/lib/redis'

import { assertAgentModel } from '../../ios-model-limits/guard'
import { voiceCapabilities } from '../capabilities'
import { holdLiveCall } from '../live-calls'
import { listRealtimeModels } from '../realtime'
import { livePace } from '../voice-tuning'

import { botCallSettings } from './bot-call-settings'
import { RelayCall } from './call'
import { guarded } from './chat'
import { silenceFor, watchAll } from './ending'
import { geminiBotAllowed, mountGeminiBot, reachesBot } from './gemini-bot'
import { mountGeminiTerms, requireGeminiTerms } from './gemini-terms'
import { RelaySlots } from './limits'
import { LiveOperator } from './operator'
import { OtherWaits } from './other-waits'
import { appSocket } from './app-socket'
import { startGeminiCall } from './gemini-call'
import { startOpenAICall } from './openai-call'
import { placesFor } from './place-automation'
import { whoSpeaks } from './persona'
import { asPersonOf, defaultRelayDeps, savedKey, watchSignIn } from './relay-deps'
import {
  callBodyLimit,
  endReasonOf,
  openedCall,
  reachesChat,
  relayProvider,
  relayProviderGate,
} from './requests'
import { openAIRouter, voiceRouter } from './router'
import { holdPlace } from './shared-places'
import { freeTakenElsewhere, shareTicket, takeTicket } from './shared-tickets'

import type { VoiceRouteDeps } from '../routes'
import type { AsPerson } from './ask'
import type { CallTicket } from './limits'
import type { RelayDeps } from './relay-deps'
import type { Upstream, UpstreamListener } from './upstream/types'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'
import type { WSContext } from 'hono/ws'

export const VOICE_RELAY_CALLS_PER_HOUR = 60
const HOUR_MS = 60 * 60 * 1000

export type { RelayDeps } from './relay-deps'

export function mountRelayRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  settings: MexericaVoiceSettings,
  deps: VoiceRouteDeps & { relay?: Partial<RelayDeps> },
) {
  const relay: RelayDeps = { ...defaultRelayDeps, ...deps.relay }
  const slots =
    relay.slots ??
    new RelaySlots(
      () => ({ maxCalls: settings.maxCalls, maxCallsPerPerson: settings.maxCallsPerPerson }),
      Date.now,
      holdPlace,
    )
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
    const destination = await relay.conversation(c, choice.sessionId)
    const gemini = settings.geminiBot === true && choice.provider === 'google'
    const bot = gemini && (await geminiBotAllowed(relay.geminiBot, userId))

    if (reachesChat({ ...choice, bot: bot || undefined }))
      await assertAgentModel(c, choice.sessionId, userId)
    await savedKey(deps.store, userId, choice.provider)
    if (redisEnabled()) await freeTakenElsewhere(slots, userId)
    const ticket = slots.open({
      ...choice,
      userId,
      ...destination,
      ...(bot ? { bot } : {}),
    })

    if (!(await deps.store.reserve(`relay-call:${userId}`, VOICE_RELAY_CALLS_PER_HOUR, HOUR_MS))) {
      slots.release(ticket.id)
      throw new AppError(429, 'voice_calls_limited', 'Too many live call requests; try again later')
    }

    if (reachesChat(ticket)) slots.prepare(ticket.id, whoSpeaks(relay.persona(ticket), ticket.car))
    await shareTicket(slots, ticket, settings.maxCallsPerPerson)

    return c.json({ call: openedCall(ticket, settings.maxCallSeconds) })
  })

  app.get('/relay/calls/:id/socket', relayOn, async (c) => {
    const userId = c.get('userId')

    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
      throw new AppError(426, 'upgrade_required', 'Connect with a WebSocket')
    const ticket = await takeTicket(slots, c.req.param('id'), userId)

    if (!ticket) throw new AppError(404, 'voice_call_not_found', 'This call is not open')
    if (reachesChat(ticket)) ticket.who ??= whoSpeaks(relay.persona(ticket), ticket.car)
    try {
      relayProvider(ticket.provider, providers())
      await relay.conversation(c, ticket.sessionId, ticket)
      await botSettings.confirm(c, ticket)
      const stored = await savedKey(deps.store, userId, ticket.provider)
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
      const authorized = (sessionId: string) =>
        relay.conversation(c, sessionId, ticket).then(
          () => true,
          () => false,
        )
      const allowed = async () =>
        (await deps.consented(userId, consent)) &&
        !(await deps.deletionPending(userId)) &&
        (await signedIn()) &&
        (await authorized(ticket.sessionId))
      const mayUse = async (sessionId = ticket.sessionId) =>
        (await allowed()) &&
        (await reachesBot(relay.geminiBot, ticket)) &&
        (sessionId === ticket.sessionId || (await authorized(sessionId)))
      const response = await upgradeWebSocket(
        c,
        callEvents(
          ticket,
          key,
          check,
          allowed,
          mayUse,
          signInId,
          asPersonOf(c, relay.dispatch, ticket.teamId),
        ),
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
    mayUse: (sessionId?: string) => Promise<boolean>,
    signInId: string | undefined,
    asPerson: AsPerson,
  ) {
    let call: RelayCall | undefined
    let releaseSignIn = () => {}
    let releaseLive = () => {}
    let over = false
    const gemini = ticket.provider === 'google'
    const places = placesFor(ticket, {
      send: (message) => call?.send(message),
      bot: async () => (await relay.persona(ticket))?.name,
    })
    const others = new OtherWaits(ticket, {
      may: mayUse,
      chat: (asked) => relay.chat(asked, asPerson),
    })
    const chat = relay.chat(ticket, asPerson)
    const operator = reachesChat(ticket)
      ? new LiveOperator({
          chat: guarded(others.over(places?.over(chat) ?? chat), mayUse, () =>
            call?.end('consent'),
          ),
          router: gemini ? voiceRouter : openAIRouter(key, deps.upstream, ticket.places),
          ...(gemini ? { wordTimes: false as const } : {}),
          owner: { userId: ticket.userId, sessionId: ticket.sessionId },
          language: ticket.language,
          get car() {
            return others.car
          },
          card: (card) => call?.send({ type: 'card', ...card }),
          ...((ticket.cards || ticket.opens) && {
            cardState: (id, state) => call?.send({ type: 'card_state', id, state }),
          }),
          end: (reason) => call?.end(reason),
          places,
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
    const connect = async (onEvent: UpstreamListener, signal: AbortSignal) => {
      const { openProviderSocket: open } = deps
      const shared = { ticket, key, who: ticket.who ?? [], open, onEvent, signal }
      const refuse = () => call?.end('consent')
      const pace = () => call?.paceInUse

      return gemini
        ? startGeminiCall(shared).then(attach)
        : startOpenAICall({ ...shared, pace, allowed, refuse, check }).then(attach)
    }

    return {
      onOpen: (_event: Event, ws: WSContext) => {
        call = new RelayCall({
          socket: appSocket(ws),
          stop: () => operator?.close(),
          transcripts: ticket.transcripts,
          destination: ticket.destination,
          maxCallSeconds: settings.maxCallSeconds,
          connect,
          failed: (error) => endReasonOf(error, check),
          onEnd: (summary, audio) => {
            over = true
            releaseSignIn()
            releaseLive()
            slots.release(ticket.id)
            relay.log({
              ...summary,
              ...audio,
              ...operator?.ledger.timings.summary(ticket.car),
              callId: ticket.id,
              provider: ticket.provider,
              model: ticket.model,
            })
            void relay.meter?.(ticket, summary)
          },
          shuttingDown: relay.shuttingDown,
          answer: (ticket.cards || ticket.opens) && operator?.tapped,
          waiting: operator && others.turns(operator),
          place: operator && places?.answered,
          allowed,
          silenceSeconds: ticket.silenceSeconds,
          pace: livePace(ticket.provider, ticket.delivery),
          watch: operator ? watchAll(operator, silence) : silence,
        })
        releaseLive = holdLiveCall(ticket.userId, () => call?.end('consent'))
        releaseSignIn = watchSignIn(relay, ticket.userId, signInId, (reason) => call?.end(reason))
        void allowed().then(
          (ok) => {
            if (!ok) call?.end('consent')
            else if (!over) void call?.open()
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
