import {
  GEMINI_BOT_VERSION,
  GEMINI_TERMS_VERSION,
  parseGeminiBot,
  parseGeminiTerms,
  parseOpenedCall,
  parseRelayText,
  relayWire,
  RELAY_PROVIDERS,
  SILENCE_CHOICES,
} from '../../src/mexerica/voice/relay-contract.ts'
import { signedIn } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { dialBackend } from '../backend-socket.ts'

import { requireSafeVoice, voiceHeaders } from './voice-request.ts'
import { voiceRequest } from './voice.ts'

import type { RelayCallRequest, RelayEvent } from '../../src/mexerica/voice/relay-contract.ts'

const RELAY = '/mexerica-voice/relay'
/** A hang-up the server does not close within this long closes from this side. */
const HANGUP_CLOSE_MS = 7_000
/** The server ends a call that sends more mutes than this in a second; the rest is dropped here. */
const MUTES_PER_SECOND = 5

/** The few parts of a WebSocket a call uses, so a test can stand in for the server. */
export type RelaySocketLike = {
  binaryType: string
  readyState: number
  send: (data: string | Uint8Array) => void
  close: (code?: number) => void
  addEventListener(
    type: 'message' | 'close' | 'error',
    listener: (event: { data?: unknown }) => void,
  ): void
}

/**
 * One call's socket, kept in the main process with the session token. It answers ping, pairs each
 * `audio {seq}` with the frame after it, ignores what it does not know, and hands the window only
 * the messages the call shows. Only allowlisted messages leave for the server.
 */
export class RelaySocket {
  private seq: number | undefined
  private over = false
  private hangupTimer: ReturnType<typeof setTimeout> | undefined
  private mutes: number[] = []
  private readonly socket: RelaySocketLike
  private readonly emit: (event: RelayEvent) => void
  private resolveClosed = () => {}
  private readonly closed = new Promise<void>((resolve) => {
    this.resolveClosed = resolve
  })

  constructor(socket: RelaySocketLike, emit: (event: RelayEvent) => void) {
    this.socket = socket
    this.emit = emit
    socket.binaryType = 'arraybuffer'
    socket.addEventListener('message', (event) => this.received(event.data))
    socket.addEventListener('close', () => this.finish('dropped'))
    socket.addEventListener('error', () => this.finish('dropped'))
  }

  send(message: unknown, now = Date.now()) {
    if (this.over || this.socket.readyState !== 1) return
    const wire = relayWire(message)

    if (wire === undefined) return
    if ((message as { type?: unknown }).type === 'mute') {
      this.mutes = this.mutes.filter((at) => now - at < 1000)
      if (this.mutes.length >= MUTES_PER_SECOND) return
      this.mutes.push(now)
    }
    this.socket.send(wire)
  }

  /** Wait for the server to release the call. Closing an OpenAI session can take up to 5 s. */
  hangup() {
    if (!this.over && !this.hangupTimer) {
      this.send({ type: 'hangup' })
      this.hangupTimer ??= setTimeout(() => this.finish('hangup'), HANGUP_CLOSE_MS)
    }

    return this.closed
  }

  private received(data: unknown) {
    if (this.over) return
    if (typeof data !== 'string') {
      const seq = this.seq

      this.seq = undefined
      if (seq !== undefined && data instanceof ArrayBuffer)
        this.emit({ type: 'audio', seq, pcm: new Uint8Array(data) })

      return
    }
    const message = parseRelayText(data)

    if (!message) return
    if (message.type === 'ping') {
      if (this.socket.readyState === 1)
        this.socket.send(JSON.stringify({ type: 'pong', n: message.n }))
    } else if (message.type === 'audio') this.seq = message.seq
    else if (message.type === 'ended') this.finish(message.reason)
    else this.emit(message)
  }

  private finish(reason: Extract<RelayEvent, { type: 'ended' }>['reason']) {
    if (this.over) return
    this.over = true
    this.resolveClosed()
    clearTimeout(this.hangupTimer)
    this.emit({ type: 'ended', reason })
    this.socket.close(1000)
  }
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined

function callRequestOf(value: unknown): RelayCallRequest {
  const fields = (value ?? {}) as Record<string, unknown>
  const provider = RELAY_PROVIDERS.find((entry) => entry === fields.provider)
  const sessionId = text(fields.sessionId, 200)

  if (!provider || !sessionId)
    throw buildAtlasError('Voice is not available on this server', 'not_found')
  const silenceSeconds = SILENCE_CHOICES.find((choice) => choice === fields.silenceSeconds)
  const language = text(fields.language, 35)
  const teamId = text(fields.teamId, 200)

  return {
    sessionId,
    teamId,
    ...(teamId && fields.useBotSettings === true && { useBotSettings: true as const }),
    provider,
    model: text(fields.model, 100),
    voice: text(fields.voice, 100),
    language: language && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(language) ? language : 'en',
    ...(silenceSeconds ? { silenceSeconds } : {}),
  }
}

type Account = Awaited<ReturnType<typeof signedIn>>
type Placing = { account: Account; stop: AbortSignal }

/**
 * A Gemini call goes out only once this account accepted, on this same server, the terms whose
 * text this app shows. Any other answer, or none, stops the call before the server is asked.
 */
async function checkGeminiTerms({ account, stop }: Placing) {
  const answer = (await voiceRequest('GET', `${RELAY}/gemini-terms`, undefined, 200, {
    account,
    stop,
  })) as { version?: unknown; accepted?: unknown } | null
  const version = answer?.version

  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version <= 0)
    throw buildAtlasError('Could not reach the server; try again', 'voice_unreachable')
  if (version !== GEMINI_TERMS_VERSION)
    throw buildAtlasError('Update the app to call your Bot', 'voice_relay_upgrade')
  if (answer?.accepted !== true)
    throw buildAtlasError(
      "Accept Google's terms for Gemini calls first",
      'voice_gemini_terms_required',
    )
}

async function dialCall(account: Account, id: string, query: string) {
  requireSafeVoice(account)

  return dialBackend(`${account.api}${RELAY}/calls/${encodeURIComponent(id)}/socket${query}`, {
    ...voiceHeaders(account),
  }) as unknown as RelaySocketLike
}

type Sender = {
  send: (channel: string, ...args: unknown[]) => void
  isDestroyed: () => boolean
  once: (event: 'destroyed', listener: () => void) => void
}

/** Calls in progress, by the window's own id for each, so events reach it before the id returns. */
const calls = new Map<string, RelaySocket>()

/**
 * Calls still being placed: a hang-up or a closed window stops the request out, and a call
 * already opened on the server closes as soon as its socket is dialed.
 */
type Attempt = { cancelled: boolean; stop: AbortController; call?: RelaySocket }
const placing = new Map<string, Attempt>()
const keyOf = (value: unknown) => text(value, 100)

function hangupCall(callKey: string) {
  const closed = calls.get(callKey)?.hangup()
  const attempt = placing.get(callKey)

  if (attempt) cancel(attempt)

  return closed
}

function cancel(attempt: Attempt) {
  attempt.cancelled = true
  attempt.stop.abort()
  void attempt.call?.hangup()
}

function closeCancelled(socket: RelaySocketLike) {
  if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'hangup' }))
  socket.close(1000)
}

/** Opens a call: the place on the server, then its socket. The token never reaches the window. */
export async function startRelayCall(sender: Sender, key: unknown, request: unknown) {
  const callKey = keyOf(key)

  if (!callKey) throw buildAtlasError('Voice is not available on this server', 'not_found')
  const { teamId, ...wanted } = callRequestOf(request)
  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''

  void hangupCall(callKey)
  const attempt: Attempt = { cancelled: false, stop: new AbortController() }

  placing.set(callKey, attempt)
  // A window that closes, even while the call is placed, leaves no microphone open on the server.
  sender.once('destroyed', () => cancel(attempt))
  let socket: RelaySocketLike

  try {
    const placed = { account: await signedIn(), stop: attempt.stop.signal }

    if (wanted.provider === 'google') await checkGeminiTerms(placed)
    if (attempt.cancelled) return
    const opened = parseOpenedCall(
      await voiceRequest('POST', `${RELAY}/calls${query}`, wanted, undefined, placed),
    )

    if (!opened) throw buildAtlasError('Update the app to call your Bot', 'voice_relay_upgrade')
    socket = await dialCall(placed.account, opened.id, query)
  } catch (error) {
    if (attempt.cancelled) return
    throw error
  } finally {
    if (placing.get(callKey) === attempt) placing.delete(callKey)
  }
  if (attempt.cancelled || sender.isDestroyed()) return closeCancelled(socket)
  const placed = new RelaySocket(socket, (event) => {
    if (event.type === 'ended' && calls.get(callKey) === placed) calls.delete(callKey)
    if (!sender.isDestroyed()) sender.send('mexerica:liveCallEvent', callKey, event)
  })

  attempt.call = placed
  calls.set(callKey, placed)
}

type Invoke = { sender: Sender }

export const relayChannels = {
  'mexerica:voiceRequests': (_e: unknown, sessionId: unknown, teamId: unknown, remove: unknown) => {
    const id = text(sessionId, 200)

    if (!id) throw buildAtlasError('Conversation not found', 'not_found')
    const team = text(teamId, 200)
    const query = team ? `?teamId=${encodeURIComponent(team)}` : ''
    const path = `${RELAY}/requests/${encodeURIComponent(id)}${query}`

    return remove === true
      ? voiceRequest('DELETE', path, undefined, 204)
      : voiceRequest('GET', path)
  },
  'mexerica:liveCallStart': (e: Invoke, key: unknown, request: unknown) =>
    startRelayCall(e.sender, key, request),
  'mexerica:liveCallSend': (_e: unknown, key: unknown, message: unknown) => {
    calls.get(keyOf(key) ?? '')?.send(message)
  },
  'mexerica:liveCallHangup': (_e: unknown, key: unknown) => hangupCall(keyOf(key) ?? ''),
  'mexerica:geminiTerms': async () =>
    parseGeminiTerms(await voiceRequest('GET', `${RELAY}/gemini-terms`)),
  'mexerica:acceptGeminiTerms': async (_e: unknown, version: unknown) => {
    // Only the terms whose text this app shows are accepted from here.
    if (version !== GEMINI_TERMS_VERSION) {
      throw buildAtlasError('Update the app to call your Bot', 'voice_relay_upgrade')
    }

    return parseGeminiTerms(await voiceRequest('PUT', `${RELAY}/gemini-terms`, { version }))
  },
  'mexerica:geminiBot': async () =>
    parseGeminiBot(await voiceRequest('GET', `${RELAY}/gemini-bot`)),
  'mexerica:chooseGeminiBot': async (_e: unknown, version: unknown, allowed: unknown) => {
    // Only the choice whose text this app shows is answered from here, with a plain yes or no.
    if (version !== GEMINI_BOT_VERSION || typeof allowed !== 'boolean') {
      throw buildAtlasError('Update the app to call your Bot', 'voice_relay_upgrade')
    }

    return parseGeminiBot(await voiceRequest('PUT', `${RELAY}/gemini-bot`, { version, allowed }))
  },
}
