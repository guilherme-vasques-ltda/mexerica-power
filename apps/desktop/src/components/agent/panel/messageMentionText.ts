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
    Number.isSafeInteger(item.start) &&
    Number.isSafeInteger(item.end) &&
    (item.mode === undefined || item.mode === 'wake' || item.mode === 'reference')
      ? [
          {
            id: item.id,
            displayName: item.displayName,
            start: item.start!,
            end: item.end!,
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

// Stands in for a Bot chip while the rest of the text is linked: no name, link or fence matches
// it. Private-use characters, which a typed message does not carry.
const placeholder = (index: number) => `\uE000${String(index)}\uE001`
const PLACEHOLDER = /\uE000(\d+)\uE001/g

/**
 * `linkMentions` for a channel post, after `link` (its entity refs, say) runs on the text. Each
 * of its Bot chips becomes a link to that Bot by the id and mode stored with it, wherever its
 * name appears and whatever the Bot is called now; the rest of the text links names as before.
 * A chip inside a fenced code block stays as written.
 */
export function linkChannelMentions(
  text: string,
  botMentions: readonly ChannelBotMention[] | undefined,
  mentions: AgentMessageMention[] | undefined,
  link: (text: string) => string = (same) => same,
): string {
  const chips = validChips(text, botMentions)

  if (chips.length === 0) return linkMentions(link(text), mentions)
  let held = ''
  let from = 0

  for (const [index, chip] of chips.entries()) {
    held += text.slice(from, chip.start) + placeholder(index)
    from = chip.end
  }
  held += text.slice(from)
  const linked = outsideFences(linkMentions(link(held), mentions), (prose) =>
    prose.replace(PLACEHOLDER, (_, index: string) => {
      const chip = chips[Number(index)]!
      const kind = chip.mode === 'reference' ? AGENT_REFERENCE : AGENT_MENTION
      const label = escapeLabel('@' + chip.displayName)

      return `[${label}](${MENTION_HREF}${encodeURIComponent(kind + chip.id)})`
    }),
  )

  // What is left was in a fence: its words, as written.
  return linked.replace(PLACEHOLDER, (_, index: string) => `@${chips[Number(index)]!.displayName}`)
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
