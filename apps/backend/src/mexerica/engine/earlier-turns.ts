// What an Agent that moved between the built-in AI and Pi is told of the turns its new session gets no
// whole copy of. The one it left had all of them, so without this the Agent would seem to forget the
// day it moves. Short messages stay whole; long ones keep their beginning.
import {
  cutFromNewest,
  fullyCarriedHistoryStart,
  historyLine,
} from '@/lib/claude-code-preview/preview-history-preamble'

import { wakeOf } from './chat-answers'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

const BUDGET_CHARS = 32_000
/** Less than this says nothing: the oldest messages are left to read_conversation instead. */
const LEAST_CHARS = 200
const FENCE = '</channel-message>'
const NOTE =
  'Turns before the recent ones, oldest first. Where a text ends in "…", only its beginning is here'
/** The built-in AI has no such tool. */
const REST = ': read the rest with read_conversation on this conversation'

type Post = { index: number; sender: { name: string; fromOwner?: true } | null; text: string }

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

/** The posts a chat's notice brought, without what the notice repeats each time. */
function postsIn(message: UIMessage): Post[] | undefined {
  const text = message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
  const start = wakeOf(message) ? text.indexOf('\n{\n') : -1

  if (start < 0) return undefined
  try {
    return (JSON.parse(text.slice(start)) as { messages?: Post[] }).messages
  } catch {
    return undefined
  }
}

/** `left` of a message's start went nowhere else: its end is already in the recent turns. */
function shortened(message: UIMessage, max: number, left?: number) {
  const posts = left ? undefined : postsIn(message)

  if (!posts) return historyLine(message, { end: { max: Math.min(max, left ?? max), marker: '…' } })

  return posts
    .map(({ index, sender, text }) => {
      const body = text.endsWith(FENCE) ? text.slice(0, -FENCE.length).trimEnd() : text
      const shown = body.length > max && body !== text ? `${cut(body, max)}\n${FENCE}` : text

      return `User: ${JSON.stringify({ index, from: sender?.name, fromOwner: sender?.fromOwner, text: shown })}`
    })
    .join('\n')
}

/** The message in `size` characters at most, what the cut leaves around its text included. */
function fitted(message: UIMessage, size: number, left?: number) {
  let max = Infinity
  let line = shortened(message, max, left)

  while (line.length > size && max > 0) {
    max = Math.max(0, Math.min(max, line.length) - (line.length - size))
    line = shortened(message, max, left)
  }

  return line
}

/** The longest text each message may keep for all of them to fit: what the short ones spare goes to the long. */
function fairShare(lengths: number[]) {
  const sorted = lengths.toSorted((a, b) => a - b)
  let left = BUDGET_CHARS

  for (const [at, length] of sorted.entries()) {
    const share = Math.floor(left / (sorted.length - at))

    if (length > share) return Math.max(share, LEAST_CHARS)
    left -= length
  }

  return Infinity
}

export function earlierTurns(
  agent: Pick<AgentConversation, 'agentRuntime' | 'mexericaPiMove'> | null | undefined,
  prior: UIMessage[],
): string | null {
  const runtime = agent?.mexericaPiMove && agent.agentRuntime

  if (runtime !== 'pi' && runtime !== ENGINE) return null
  const said = ({ role }: UIMessage) => role === 'user' || role === 'assistant'
  const left = prior.slice(0, fullyCarriedHistoryStart(prior)).filter(said)
  const newest = prior.findLast(said)
  const startOf = (message: UIMessage) => (message === newest ? cutFromNewest(message) : undefined)
  const share = fairShare(left.map((m) => shortened(m, Infinity, startOf(m)).length))
  const lines: string[] = []
  let room = BUDGET_CHARS

  for (const message of left.toReversed()) {
    const line = fitted(message, share, startOf(message))

    if (line.length > room) break
    room -= line.length
    lines.unshift(line)
  }

  return lines.length ? `${NOTE}${runtime === 'pi' ? REST : ''}.\n${lines.join('\n')}` : null
}
