import type { AgentMessageMention, ChannelBotMention } from '../../../api/mention-types'

/** A fragment, so sanitizing keeps it and it never leaves the app. */
export const MENTION_HREF = '#mention:'
/** A chat's agent, told apart from a person's id in a mention link. */
export const AGENT_MENTION = 'agent:'
/** A chat's agent a post only cited as context, without waking it (MEP-792). */
export const AGENT_REFERENCE = 'agent-reference:'

/** A post's Bot chips as stored: in order, an absent mode a wake, a malformed one dropped. */
export function parseBotMentions(value: unknown): ChannelBotMention[] | undefined {
  if (!Array.isArray(value)) return undefined
  const mentions = value.flatMap((item: Partial<ChannelBotMention> | null) =>
    typeof item?.id === 'string' &&
    item.id &&
    typeof item.displayName === 'string' &&
    typeof item.start === 'number' &&
    typeof item.end === 'number' &&
    Number.isSafeInteger(item.start) &&
    Number.isSafeInteger(item.end) &&
    item.start >= 0 &&
    item.end > item.start &&
    (item.mode === undefined || item.mode === 'wake' || item.mode === 'reference')
      ? [
          {
            id: item.id,
            displayName: item.displayName,
            start: item.start,
            end: item.end,
            mode: item.mode ?? 'wake',
          },
        ]
      : [],
  )

  return mentions.length > 0 ? mentions : undefined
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

/**
 * Turns each `@Name` the message mentions into a markdown link the transcript
 * renders as that person. Longer names first, so `@Mei Chen` beats `@Mei`.
 * Fenced code blocks keep their `@Name` as written: a link would change the code.
 */
export function linkMentions(text: string, mentions: AgentMessageMention[] | undefined): string {
  if (!mentions?.length || !text.includes('@')) return text
  const byName = new Map(mentions.map((mention) => [mention.displayName, mention.id]))
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp)
  const pattern = new RegExp(String.raw`(?<![\w.@])@(${names.join('|')})(?![\w@])`, 'g')

  return outsideFences(text, (prose) =>
    prose.replace(pattern, (_, name: string) => {
      const label = escapeLabel(`@${name}`)
      const id = encodeURIComponent(byName.get(name) ?? '')

      return `[${label}](${MENTION_HREF}${id})`
    }),
  )
}

type HtmlNode = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HtmlNode[]
}

const textNode = (value: string): HtmlNode => ({ type: 'text', value })

/** Link structured occurrences after Markdown parses, so links and code keep their original text. */
export function linkChannelMentions(
  text: string,
  botMentions: readonly ChannelBotMention[] | undefined,
  mentions: AgentMessageMention[] | undefined,
  link: (text: string) => string = (same) => same,
) {
  const chips = validChips(text, botMentions)

  if (chips.length === 0) return { markdown: linkMentions(link(text), mentions) }
  // Keep markers distinct from both typed and entity-encoded private-use characters.
  const visible = text.replace(/&#(?:0*57344|x0*e000);?/gi, '\uE000')
  const used = new Set([...visible.matchAll(/\uE000(\d+):/g)].map((match) => match[1]))
  let sequence = 0

  while (used.has(String(sequence))) sequence++
  const prefix = `\uE000${String(sequence)}:`
  const pattern = new RegExp(`${prefix}(\\d+)\uE001`, 'g')
  const restore = (value: string) =>
    value.replace(pattern, (token, index: string) => {
      const chip = chips[Number(index)]

      return chip ? `@${chip.displayName}` : token
    })
  let held = ''
  let from = 0

  for (const [index, chip] of chips.entries()) {
    held += text.slice(from, chip.start) + `${prefix}${String(index)}\uE001`
    from = chip.end
  }
  held += text.slice(from)

  function linkChips(value: string): HtmlNode[] {
    const nodes: HtmlNode[] = []
    let offset = 0

    for (const match of value.matchAll(pattern)) {
      const chip = chips[Number(match[1])]

      if (!chip) continue
      const kind = chip.mode === 'reference' ? AGENT_REFERENCE : AGENT_MENTION
      const href = MENTION_HREF + encodeURIComponent(kind + chip.id)

      nodes.push(textNode(value.slice(offset, match.index)), {
        type: 'element',
        tagName: 'a',
        properties: { href },
        children: [textNode(`@${chip.displayName}`)],
      })
      offset = match.index + match[0].length
    }
    nodes.push(textNode(value.slice(offset)))

    return nodes
  }

  function transform(node: HtmlNode, inLiteral = false): void {
    const literal = inLiteral || ['a', 'pre', 'code'].includes(node.tagName ?? '')

    for (const [key, value] of Object.entries(node.properties ?? {})) {
      if (typeof value !== 'string') continue
      node.properties![key] = restore(value)
    }
    node.children = node.children?.flatMap((child) => {
      if (child.type === 'text' && child.value)
        return literal ? [textNode(restore(child.value))] : linkChips(child.value)
      transform(child, literal)

      return [child]
    })
  }

  return {
    markdown: linkMentions(link(held), mentions),
    mentionLinks: () => (tree: HtmlNode) => transform(tree),
  }
}

function validChips(text: string, chips: readonly ChannelBotMention[] | undefined) {
  let end = 0

  return [...(chips ?? [])]
    .sort((a, b) => a.start - b.start)
    .filter((chip) => {
      const holds = chip.start >= end && text.slice(chip.start, chip.end) === `@${chip.displayName}`

      if (holds) end = chip.end

      return holds
    })
}
