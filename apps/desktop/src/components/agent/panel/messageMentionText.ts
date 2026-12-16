import type { AgentMessageMention } from '../../../api/agent-types'

/** A fragment, so sanitizing keeps it and it never leaves the app. */
export const MENTION_HREF = '#mention:'
/** A chat's agent, told apart from a person's id in a mention link. */
export const AGENT_MENTION = 'agent:'

/** DOM attribute storing the mentioned teammate ID on a composer mention chip. */
export const MENTION_ATTR = 'data-mention-user-id'

function collectChips(el: HTMLElement | null): AgentMessageMention[] {
  const chips =
    typeof el?.querySelectorAll === 'function'
      ? el.querySelectorAll<HTMLElement>(`[${MENTION_ATTR}]`)
      : []
  const list: AgentMessageMention[] = []

  for (const chip of chips) {
    const id = chip.getAttribute(MENTION_ATTR)
    const displayName = (chip.textContent ?? '').replace(/^@/, '')

    if (id && displayName) list.push({ id, displayName })
  }

  return list
}

/** Every mention chip in the editor in document order, keeping repeats so draft reloads preserve recipients. */
export function mentionedChips(el: HTMLElement | null): AgentMessageMention[] {
  return collectChips(el)
}

/** The teammates the editor's chips mention, once each, named as the chip shows them. */
export function mentionedMembers(el: HTMLElement | null): AgentMessageMention[] {
  const byId = new Map<string, string>()

  for (const { id, displayName } of collectChips(el)) {
    if (!byId.has(id)) byId.set(id, displayName)
  }

  return [...byId].map(([id, displayName]) => ({ id, displayName }))
}

export function parseMentions(value: unknown): AgentMessageMention[] | undefined {
  if (!Array.isArray(value)) return undefined
  const mentions = value.flatMap((item: Partial<AgentMessageMention> | null) =>
    typeof item?.id === 'string' &&
    item.id &&
    typeof item.displayName === 'string' &&
    item.displayName
      ? [{ id: item.id, displayName: item.displayName }]
      : [],
  )

  return mentions.length > 0 ? mentions : undefined
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
const escapeLabel = (s: string) => s.replace(/[\\`*_[\]~<>]/g, String.raw`\$&`)

// A line that opens or closes a fenced code block, and its fence.
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/

/** Applies `link` to the prose of `text`, leaving fenced code blocks as written. */
export function outsideFences(text: string, link: (prose: string) => string): string {
  const out: string[] = []
  let prose: string[] = []
  let fence = ''
  const flush = () => {
    if (prose.length) out.push(link(prose.join('\n')))
    prose = []
  }

  for (const line of text.split('\n')) {
    const marker = FENCE_LINE.exec(line)?.[1] ?? ''

    if (fence) {
      out.push(line)
      // Closed by the same character, at least as long, and nothing after it.
      const closes =
        marker.startsWith(fence[0]) &&
        marker.length >= fence.length &&
        !line.trim().slice(marker.length).trim()

      if (closes) fence = ''
    } else if (marker) {
      flush()
      out.push(line)
      fence = marker
    } else prose.push(line)
  }
  flush()

  return out.join('\n')
}

export type MentionSegment =
  { type: 'text'; text: string } | { type: 'mention'; mention: AgentMessageMention }

function pushTextSegment(segments: MentionSegment[], text: string) {
  if (!text) return
  const prev = segments.at(-1)

  if (prev?.type === 'text') prev.text += text
  else segments.push({ type: 'text', text })
}

function nextMentionForName(
  byName: Map<string, AgentMessageMention[]>,
  name: string | undefined,
): AgentMessageMention | undefined {
  const queue = name ? byName.get(name) : undefined

  if (!queue?.length) return undefined

  return queue.length > 1 ? queue.shift() : queue[0]
}

export type MentionSegmenter = (text: string) => MentionSegment[]

/**
 * Stateful `@Name` mention matcher across segments of one message/draft:
 * longer names beat prefixes and duplicate display names match in FIFO order.
 */
export function createMentionSegmenter(
  mentions: AgentMessageMention[] | undefined,
): MentionSegmenter {
  if (!mentions?.length) return (text) => [{ type: 'text', text }]
  const byName = new Map<string, AgentMessageMention[]>()

  for (const mention of mentions) {
    const isAgent = mention.id.startsWith(AGENT_MENTION)
    const list = byName.get(mention.displayName)

    if (!list) {
      byName.set(mention.displayName, [mention])
    } else if (!isAgent) {
      // People override fallback agent mentions sharing the same name, while duplicate people keep FIFO order.
      const people = list.filter((entry) => !entry.id.startsWith(AGENT_MENTION))

      byName.set(mention.displayName, [...people, mention])
    } else if (list.every((entry) => entry.id.startsWith(AGENT_MENTION))) {
      byName.set(mention.displayName, [mention])
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp)

  if (names.length === 0) return (text) => [{ type: 'text', text }]
  const pattern = new RegExp(String.raw`(?<![\w.@])@(${names.join('|')})(?![\w@])`, 'g')

  const state = { fence: '' }

  return (text) => splitWithFences(text, pattern, byName, state)
}

/**
 * Splits `text` into plain text and `@Name` teammate mentions outside fenced code blocks.
 * Longer names first, so `@Mei Chen` beats `@Mei`; duplicate display names match in order.
 */
export function mentionSegments(
  text: string,
  mentions: AgentMessageMention[] | undefined,
): MentionSegment[] {
  return createMentionSegmenter(mentions)(text)
}

function splitWithFences(
  text: string,
  pattern: RegExp,
  byName: Map<string, AgentMessageMention[]>,
  state: { fence: string },
): MentionSegment[] {
  const segments: MentionSegment[] = []
  let prose: string[] = []
  let pendingNewline = false
  const sep = () => {
    if (pendingNewline) pushTextSegment(segments, '\n')
    pendingNewline = false
  }
  const flush = () => {
    if (!prose.length) return
    sep()
    const chunk = prose.join('\n')
    let cursor = 0

    if (chunk.includes('@')) {
      for (const match of chunk.matchAll(pattern)) {
        const at = match.index
        const mention = nextMentionForName(byName, match[1])

        if (!mention) continue
        pushTextSegment(segments, chunk.slice(cursor, at))
        segments.push({ type: 'mention', mention })
        cursor = at + match[0].length
      }
    }
    pushTextSegment(segments, chunk.slice(cursor))
    prose = []
    pendingNewline = true
  }

  for (const line of text.split('\n')) {
    const marker = FENCE_LINE.exec(line)?.[1] ?? ''

    if (state.fence) {
      sep()
      pushTextSegment(segments, line)
      pendingNewline = true
      const closes =
        marker.startsWith(state.fence[0]) &&
        marker.length >= state.fence.length &&
        !line.trim().slice(marker.length).trim()

      if (closes) state.fence = ''
    } else if (marker) {
      flush()
      sep()
      pushTextSegment(segments, line)
      pendingNewline = true
      state.fence = marker
    } else prose.push(line)
  }
  flush()

  return segments
}

/**
 * Turns each `@Name` the message mentions into a markdown link the transcript
 * renders as that person. Longer names first, so `@Mei Chen` beats `@Mei`.
 * Fenced code blocks keep their `@Name` as written: a link would change the code.
 */
export function linkMentions(text: string, mentions: AgentMessageMention[] | undefined): string {
  if (!mentions?.length || !text.includes('@')) return text

  return mentionSegments(text, mentions)
    .map((segment) => {
      if (segment.type === 'text') return segment.text
      const label = escapeLabel(`@${segment.mention.displayName}`)
      const id = encodeURIComponent(segment.mention.id)

      return `[${label}](${MENTION_HREF}${id})`
    })
    .join('')
}
