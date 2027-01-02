// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the person asks Skyberga goes to Skyberga's own conversation and is answered in the panel.
// No window shows that conversation, and no Bot's conversation hears of it.
import { randomUUID } from 'node:crypto'

import { REPLY_MAX } from './host-wire.ts'

import type { PanelReply } from './host-wire.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'

export type ChatPlace = { teamId: string; conversationId: string }
export type CropPart = {
  type: 'transfer-upload'
  status: 'ready'
  groupId: string
  files: { fileName: string; size: number; status: 'ready' }[]
}
type ChromeAsk = Pick<SkybergaGrant, 'sessionId' | 'generation'>
type Start = (
  args: {
    streamId: string
    sessionId: string
    teamId: string
    messages: unknown[]
    locale: string
    chromeAsk?: ChromeAsk
  },
  hear: (event: unknown) => void,
) => Promise<void>
type Options = {
  start: Start
  abort: (streamId: string) => Promise<unknown>
  locale: () => string
  publish: (reply: PanelReply | null) => void
  /** The answer to something asked out loud, as it is written. `done`: nothing more will come. */
  aloud?: (id: string, answer: string, done: boolean) => void
  /** Nothing of it reached the server: the words go back to the box. */
  giveBack: (text: string) => void
  /** A crop waits this long for the question about it. */
  cropWaitMs?: number
  /** A stopped turn holds the next one for this long at most. */
  stopWaitMs?: number
}
/** A message the app writes by itself: what comes of it is for the app, and the panel says nothing. */
export type HelpTurn = {
  messageId: string
  ended: Promise<'done' | 'failed'>
  stop: () => void
}
type Quiet = { messageId: string; over: (how: 'done' | 'failed') => void }
type Request = {
  place: ChatPlace
  text: string
  crops: CropPart[]
  quiet?: Quiet
  spoken?: boolean
  chromeAsk?: ChromeAsk
}
type Running = Request & { streamId: string; ended: Promise<void> }

const FAILED = new Set(['error', 'chat-unconfirmed', 'topic-send-refused', 'aborted'])
/** Not failures, and nothing to say about them either. */
const QUIET = new Set(['end', 'sse', 'queued', 'kept'])

function deltaOf(frame: Record<string, unknown>) {
  const texts = [frame.delta, frame.text, frame.content, frame.textDelta]

  return texts.find((value): value is string => typeof value === 'string') ?? ''
}

export function createPanelChat(options: Options) {
  const { start, abort, locale, publish, giveBack } = options
  const { cropWaitMs = 1500, stopWaitMs = 10_000 } = options
  let waiting: Request[] = []
  let running: Running | null = null
  let crops: { place: ChatPlace; parts: CropPart[]; timer: ReturnType<typeof setTimeout> } | null =
    null
  let last: PanelReply | null = null
  let leaving: Promise<unknown> = Promise.resolve()

  function show(next: Omit<PanelReply, 'waiting'>) {
    last = { ...next, text: next.text.slice(0, REPLY_MAX), waiting: waiting.length }
    publish(last)
  }

  function run(request: Request) {
    const { place, text, crops: parts, quiet, chromeAsk } = request
    const streamId = randomUUID()
    let answer = ''
    let fresh = false
    let reached = false
    let failed = false
    const mine = () => running?.streamId === streamId
    const hear = (event: unknown) => {
      if (!mine() || typeof event !== 'object' || event === null) return
      const { type, data } = event as { type?: unknown; data?: unknown }

      if (type !== 'sse') {
        // The app's own notices about the AI (not set up, out of usage) all mean no answer here.
        if (typeof type === 'string' && (FAILED.has(type) || !QUIET.has(type))) failed = true
        if (type === 'queued' || type === 'kept') reached = true

        return
      }
      reached = true
      const frame = (data ?? {}) as Record<string, unknown>

      // Each stretch of text replaces the one before: the panel shows the latest thing said.
      if (frame.type === 'text-start' || frame.type === 'tool-input-start') fresh = true
      if (frame.type !== 'text-delta') return
      const delta = deltaOf(frame)

      if (!delta || quiet) return
      answer = fresh ? delta : answer + delta
      fresh = false
      if (request.spoken) options.aloud?.(streamId, answer, false)
      show({ id: streamId, status: 'working', text: answer })
    }
    const messages = [
      {
        id: quiet?.messageId ?? randomUUID(),
        role: 'user',
        ...(quiet && { metadata: { savedHelp: true } }),
        parts: [
          ...parts.map((data) => ({ type: 'data-attachment', data })),
          ...(text ? [{ type: 'text', text }] : []),
        ],
      },
    ]
    const turn = leaving
      .then(() =>
        mine()
          ? start(
              {
                streamId,
                sessionId: place.conversationId,
                teamId: place.teamId,
                messages,
                locale: locale(),
                ...(!quiet && parts.length === 0 && chromeAsk && { chromeAsk }),
              },
              hear,
            )
          : undefined,
      )
      .catch(() => {
        failed = true
      })
    const ended = turn.then(() => {
      if (!mine()) return
      running = null
      if (quiet) {
        quiet.over(failed ? 'failed' : 'done')
        next()

        return
      }
      if (failed && !reached && text) giveBack(text)
      // Its voice is asked for first, so no screen shows it idle in between.
      if (request.spoken) options.aloud?.(streamId, answer, true)
      show({ id: streamId, status: failed ? 'failed' : 'done', text: answer })
      next()
    })

    running = { ...request, streamId, ended }
    if (!quiet) show({ id: streamId, status: 'working', text: '' })
  }

  function next() {
    if (running) return
    const request = waiting.shift()

    if (request) run(request)
  }

  function add(request: Request) {
    waiting.push(request)
    // The person asked for something: what the app looked for by itself is over.
    if (running?.quiet) {
      halt()
      next()
    } else if (running && last) show(last)
    else next()
  }

  /** Ends the turn in course. The next one waits until it let go. */
  function halt() {
    const stopped = running

    running = null
    if (!stopped) return
    stopped.quiet?.over('failed')
    const limit = new Promise((resolve) => {
      setTimeout(resolve, stopWaitMs).unref()
    })

    void abort(stopped.streamId).catch(() => {})
    leaving = Promise.race([stopped.ended, limit])
  }

  function takeCrops(): CropPart[] {
    if (!crops) return []
    const { parts, timer } = crops

    clearTimeout(timer)
    crops = null

    return parts
  }

  return {
    localAnswer(text: string, signal: AbortSignal) {
      if (signal.aborted || running || waiting.length) return false
      const id = randomUUID()

      show({ id, text, status: 'done' })
      signal.addEventListener(
        'abort',
        () => {
          if (last?.id !== id) return
          last = null
          publish(null)
        },
        { once: true },
      )

      return true
    },
    ask(place: ChatPlace, text: string, spoken = false, grant?: SkybergaGrant) {
      const chromeAsk =
        grant?.mode === 'act' && grant.conversationId === place.conversationId && text.trim()
          ? { sessionId: grant.sessionId, generation: grant.generation }
          : undefined

      add({ place, text, crops: takeCrops(), spoken, chromeAsk })
    },
    /** Null while something the person asked for is being answered. */
    help(place: ChatPlace, text: string): HelpTurn | null {
      if (running || waiting.length) return null
      const messageId = randomUUID()
      const ended = new Promise<'done' | 'failed'>((over) => {
        run({ place, text, crops: [], quiet: { messageId, over } })
      })

      return {
        messageId,
        ended,
        stop() {
          if (running?.quiet?.messageId !== messageId) return
          halt()
          next()
        },
      }
    },
    /** The question about a crop comes right after it, and both go in one message. */
    attach(place: ChatPlace, part: CropPart, cropOnly?: true) {
      if (cropOnly) {
        add({ place, text: '', crops: [part] })

        return
      }
      const parts = [...takeCrops(), part]
      const timer = setTimeout(() => {
        const request = { place, text: '', crops: takeCrops() }

        if (request.crops.length) add(request)
      }, cropWaitMs)

      crops = { place, parts, timer }
    },
    current: () => last,
    /** The session is over: what was asked in it stops, and nothing left in line goes out. */
    end() {
      takeCrops()
      waiting = []
      if (last) {
        last = null
        publish(null)
      }
      halt()
    },
  }
}
