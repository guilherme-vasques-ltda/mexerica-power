// Mexerica: what pi-installed-move.ts reads in the requests the AI got.
import { must } from './binding-access-scenarios.ts'

import type { Asked } from './pi-installed-move-ai.ts'

export const KEY = 'e2e-own-key-0001'
export const INSTRUCTION = 'INSTRUCTION-TANGERINE-SEVEN'

/** What of the conversation one request carried, counting each numbered message and answer. */
export function carried({ messages }: Asked) {
  const text = JSON.stringify(messages)
  const found = (pattern: RegExp) => {
    const all = [...text.matchAll(pattern)].map(([, id]) => id!)

    return { distinct: new Set(all).size, all: all.length, ids: new Set(all) }
  }

  return {
    chars: text.length,
    sent: found(/MSG-(\d\d) /gu),
    replies: found(/REPLY-(\d\d)/gu),
    instructions: text.split(INSTRUCTION).length - 1,
  }
}

/** The earlier messages a request carried whose answer it did not: every one has an answer. */
export function unanswered({ sent, replies }: ReturnType<typeof carried>, current: string) {
  return [...sent.ids].filter((id) => id !== current && !replies.ids.has(id)).toSorted()
}

/** Whether every earlier message and answer arrived, each once (the new message is in `sent`). */
export function complete({ sent, replies }: ReturnType<typeof carried>, earlier: number[]) {
  const [messages, answers] = earlier as [number, number]
  const once = sent.all === sent.distinct && replies.all === replies.distinct

  return once && sent.distinct === messages + 1 && replies.distinct === answers
}

export function sameAi(requests: Asked[]) {
  const other = requests.filter((r) => r.key !== `Bearer ${KEY}` || r.model !== 'first')
  const got = [...new Set(other.map((r) => [r.key, r.model].join(' ')))]

  must(!other.length, `the same key and model, got ${got.join()}`)
}

export function once(requests: Asked[]) {
  const counts = [...new Set(requests.map((r) => carried(r).instructions))].join()

  must(counts === '1', `the instructions once in each request, got ${counts}`)
}
