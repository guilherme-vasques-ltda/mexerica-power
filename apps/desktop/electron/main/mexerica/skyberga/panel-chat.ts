// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the person asks Skyberga goes to Skyberga's own conversation and is answered in the panel.
// No window shows that conversation, and no Bot's conversation hears of it.
import { randomUUID } from 'node:crypto'

import { REPLY_MAX } from './host-wire.ts'

import type { PanelReply } from './host-wire.ts'

export type ChatPlace = { teamId: string; conversationId: string }
export type CropPart = {
  type: 'transfer-upload'
  status: 'ready'
  groupId: string
  files: { fileName: string; size: number; status: 'ready' }[]
}
type Start = (
  args: {
    streamId: string
    sessionId: string
    teamId: string
    messages: unknown[]
    locale: string
  },
  hear: (event: unknown) => void,
) => Promise<void>
type Options = {
  start: Start
  abort: (streamId: string) => Promise<unknown>
  locale: () => string
  publish: (reply: PanelReply | null) => void
  /** Nothing of it reached the server: the words go back to the box. */
  giveBack: (text: string) => void
  /** A crop waits this long for the question about it. */
  cropWaitMs?: number
  /** A stopped turn holds the next one for this long at most. */
  stopWaitMs?: number
}
type Request = { place: ChatPlace; text: string; crops: CropPart[] }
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
    const { place, text, crops: parts } = request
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

      if (!delta) return
      answer = fresh ? delta : answer + delta
      fresh = false
      show({ id: streamId, status: 'working', text: answer })
    }
    const messages = [
      {
        id: randomUUID(),
        role: 'user',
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
      if (failed && !reached && text) giveBack(text)
      show({ id: streamId, status: failed ? 'failed' : 'done', text: answer })
      next()
    })

    running = { ...request, streamId, ended }
    show({ id: streamId, status: 'working', text: '' })
  }

  function next() {
    if (running) return
    const request = waiting.shift()

    if (request) run(request)
  }

  function add(request: Request) {
    waiting.push(request)
    if (running && last) show(last)
    else next()
  }

  function takeCrops(): CropPart[] {
    if (!crops) return []
    const { parts, timer } = crops

    clearTimeout(timer)
    crops = null

    return parts
  }

  return {
    ask(place: ChatPlace, text: string) {
      add({ place, text, crops: takeCrops() })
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
      const stopped = running

      running = null
      if (last) {
        last = null
        publish(null)
      }
      if (!stopped) return
      const limit = new Promise((resolve) => {
        setTimeout(resolve, stopWaitMs).unref()
      })

      void abort(stopped.streamId).catch(() => undefined)
      leaving = Promise.race([stopped.ended, limit])
    },
  }
}
