import { hidesSecret, inWords } from './reading'
import { systemClock } from './clock'
import { SAID } from './words'

import type { Ask } from './ask'
import type { ChatBridge } from './chat'
import type { Clock } from './clock'
import type { AppMessage, ServerMessage } from './protocol'
import type { Field } from './reading'
import type { Redacted } from './redact'

/**
 * An automation by place asked for in a call (MEP-1912). The server never learns which places the
 * person keeps: it asks the iPhone about the one they named, reads the whole automation back, and
 * after their yes the iPhone creates it, as its own screen does.
 */

export type PlaceWords = { event: 'arrive' | 'leave'; place: string; task: string }

const PLACE_MAX = 80
const TASK_MAX = 1_000

/** How long the iPhone has to say whether it knows the place, and to create the automation. */
export const PLACE_REPLY_MS = 5_000
export const PLACE_CREATE_MS = 15_000

/** What a model made of the request, checked field by field; anything else is nothing. */
export function placeWords(value: unknown): PlaceWords | undefined {
  const { event, place, task } = (value ?? {}) as Record<string, unknown>
  const text = (given: unknown, max: number) =>
    typeof given === 'string' && given.trim() && given.trim().length <= max ? given.trim() : ''
  const words = { place: text(place, PLACE_MAX), task: text(task, TASK_MAX) }

  return (event === 'arrive' || event === 'leave') && words.place && words.task
    ? { event, ...words }
    : undefined
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
const wordsIn = (text: string) =>
  [...segmenter.segment(text)]
    .filter((part) => part.isWordLike)
    .map(({ segment, index }) => ({
      word: segment.toLowerCase(),
      from: index,
      to: index + segment.length,
    }))

/**
 * What to do, in the person's own words. The model only points at it: a word left out at the edge
 * can turn it around ("do not delete"). Said after the place, it is all that follows the place;
 * said before, it begins where the sentence does. The place and the task must each be one unbroken
 * run of what was said, numbers included; otherwise there is none.
 */
function taskSaid(said: string, place: string, task: string) {
  const text = said.normalize('NFC')
  const heard = wordsIn(text)
  const runs = (written: string) => {
    const wrote = wordsIn(written.normalize('NFC'))

    return heard.flatMap((_, at) =>
      wrote.length > 0 && wrote.every(({ word }, i) => heard[at + i]?.word === word)
        ? [{ start: at, end: at + wrote.length }]
        : [],
    )
  }
  const places = runs(place)
  const tasks = runs(task)
  const before = places.find(({ end }) => tasks.some(({ start }) => start >= end))
  const first = tasks.find(({ end }) => places.some(({ start }) => start >= end))
  const opening = heard[before?.end ?? 0]
  const end = before ? text.length : heard[(first?.end ?? 0) - 1]?.to

  return opening && end && text.slice(opening.from, end).trim()
}

/** The function a voice model or the router calls for it. */
export const PLACE_FUNCTION = {
  name: 'place_automation',
  description:
    'Prepares an automation that the Bot runs every time the person arrives at a place, or every time they leave it. Only when the person asked for that. place and task are each one unbroken piece of their own words, copied exactly, without the words that say when, and with every condition or exception they said. The server reads it all back and asks yes or no before anything is created.',
  parameters: {
    type: 'object',
    properties: {
      event: { type: 'string', enum: ['arrive', 'leave'] },
      place: { type: 'string' },
      task: { type: 'string' },
    },
    required: ['event', 'place', 'task'],
  },
}

type PlaceMessage = Extract<AppMessage, { type: 'place' | 'place_created' }>
type Options = {
  send: (message: ServerMessage) => void
  /** The name of the Bot of this call. */
  bot: () => Promise<string | undefined>
  clock?: Clock
}

const REFUSED = {
  unknown: SAID.placeUnknown,
  permission: SAID.placePermission,
  full: SAID.placeFull,
}

export class PlaceAutomations {
  private count = 0
  /** What waits for the person's yes or no. */
  private waiting: { ask: Ask; words: PlaceWords } | undefined
  private reply: { id: string; take: (message?: PlaceMessage) => void } | undefined
  private told: string | null = null
  private readonly clock: Clock

  constructor(private readonly options: Options) {
    this.clock = options.clock ?? systemClock
  }

  /** The conversation as the call sees it, with the automation among what waits for an answer. */
  over(chat: ChatBridge): ChatBridge {
    return {
      ...chat,
      asks: async () => [...(await chat.asks()), ...(this.waiting ? [this.waiting.ask] : [])],
      answer: (key, said) => {
        if (key !== this.waiting?.ask.key) return chat.answer(key, said)
        if (said.verdict === 'other') return Promise.resolve('unclear')
        const { ask, words } = this.waiting

        this.waiting = undefined
        if (said.verdict === 'yes') void this.create(ask.id, words)

        return Promise.resolve('taken')
      },
      news: () => {
        const { told } = this

        this.told = null

        return told ? Promise.resolve(told) : chat.news()
      },
    }
  }

  /**
   * Prepares one from what the person said, and tells the voice what to say of it. What a model
   * wrote counts only while it is exactly what the person said.
   */
  async propose({ event, place, ...model }: PlaceWords, said: string): Promise<Redacted> {
    this.waiting = undefined
    const task = taskSaid(said, place, model.task)

    if (!task || task.length > TASK_MAX) return SAID.placeAgain
    const id = `place-${String(++this.count)}`
    const words = { event, place, task }
    const fields: Field[] = [
      ['when', inWords(event === 'leave' ? 'when you leave' : 'when you arrive'), true],
      ['place', place],
      ['what to do', task],
      ['Bot', (await this.options.bot().catch(() => undefined)) ?? inWords('this Bot')],
    ]

    if (await hidesSecret('create an automation', fields)) return SAID.placeSecret
    const reply = await this.ask(id, { type: 'place', id, place }, PLACE_REPLY_MS)

    if (reply?.type !== 'place') return SAID.placeNoAnswer
    if (reply.state !== 'ready') return REFUSED[reply.state]
    this.waiting = {
      ask: { id, key: id, kind: 'yesno', own: true, title: 'create an automation', fields },
      words,
    }

    return SAID.placeNext
  }

  /** An answer of the iPhone; one that nobody waits for any more changes nothing. */
  readonly answered = (message: PlaceMessage) => {
    if (message.id === this.reply?.id) this.reply.take(message)

    return true
  }

  private async create(id: string, words: PlaceWords) {
    const reply = await this.ask(id, { type: 'place_create', id, ...words }, PLACE_CREATE_MS)

    this.told =
      reply?.type !== 'place_created'
        ? 'The iPhone did not confirm that the automation was created. It can be checked in Automations, in the app.'
        : reply.ok
          ? 'The automation was created. It is in Automations, in the app.'
          : 'The automation was not created. It can be tried again, or created in Automations, in the app.'
  }

  private ask(id: string, message: ServerMessage, ms: number) {
    this.reply?.take()

    return new Promise<PlaceMessage | undefined>((resolve) => {
      const stop = this.clock.after(ms, () => this.reply?.take())

      this.reply = {
        id,
        take: (reply) => {
          stop()
          this.reply = undefined
          resolve(reply)
        },
      }
      this.options.send(message)
    })
  }
}

/** The automations by place of a call, when its app takes them. */
export const placesFor = (ticket: { places?: true }, options: Options) =>
  ticket.places && new PlaceAutomations(options)
