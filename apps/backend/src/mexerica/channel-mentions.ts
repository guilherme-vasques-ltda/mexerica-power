// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type BotMention = { id: string; mode: 'wake' | 'reference' }

/** An explicit selection that went stale is never turned into a broadcast. */
export function botMentions(value: unknown, members?: readonly string[]): BotMention[] | undefined {
  if (!Array.isArray(value)) return undefined
  const mentions: BotMention[] = []

  // At most 80 choices from the composer, plus one server-resolved reply when read back.
  for (const raw of value.slice(0, members ? 80 : 81) as unknown[]) {
    if (!raw || typeof raw !== 'object' || !('id' in raw) || !('mode' in raw)) continue
    const { id, mode } = raw

    if (typeof id !== 'string' || !id || (members && !members.includes(id))) continue
    if (mode === 'wake' || mode === 'reference') mentions.push({ id, mode })
  }

  return mentions
}

export function botContextOnly(metadata: { botMentions?: BotMention[] }, agentId: string) {
  return (
    !!metadata.botMentions &&
    !metadata.botMentions.some((m) => m.mode === 'wake' && m.id === agentId)
  )
}

const WORD_START = String.raw`(?<![\p{L}\p{M}\p{N}_.+-])`
const WORD_END = String.raw`(?![\p{L}\p{M}\p{N}_])`
const escapeName = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Text-only legacy clients and Bot posts. A longer match consumes the whole name.
 * Identical names cannot identify a person or Bot, so a chip is needed for them. */
export function namedRecipients(text: string, names: { id: string; name: string }[]) {
  const byName = new Map<string, string | null>()

  for (const { id, name } of names) {
    const key = name.trim().toLowerCase()

    if (key) byName.set(key, byName.has(key) && byName.get(key) !== id ? null : id)
  }
  let rest = text.toLowerCase()
  let matched = false
  const ids: string[] = []

  for (const [name, id] of [...byName].sort(([a], [b]) => b.length - a.length)) {
    if (!rest.includes('@')) break
    if (!rest.includes(`@${name}`)) continue
    const pattern = new RegExp(`${WORD_START}@${escapeName(name)}${WORD_END}`, 'gu')

    if (!pattern.test(rest)) continue
    matched = true
    if (id) ids.push(id)
    rest = rest.replace(pattern, ' ')
  }

  return { ids, matched }
}
