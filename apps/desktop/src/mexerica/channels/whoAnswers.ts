import type { ChannelAgent } from '../../api/channel-face'

/** What a channel message says so far about who should answer it. */
export type Addressing = {
  /** Its mention chips: `agent:wake:<id>`, `agent:reference:<id>`, or a person's id. */
  chips: string[]
  text: string
  /** The Agent whose post it replies to. */
  repliedTo?: string
}

export type Answering = {
  /** `can`: each decides; `only`: called by name; `paused`: called or here, and paused; `nobody`: only talked about. */
  kind: 'can' | 'only' | 'paused' | 'nobody' | 'people'
  agents: ChannelAgent[]
}

const WORD = String.raw`[\p{L}\p{M}\p{N}_]`

/** Agents the text names with `@`, the longest name first, as the server reads a message without chips. */
function named(text: string, agents: ChannelAgent[]) {
  const ids = new Set<string>()
  let rest = text.toLowerCase()

  for (const agent of [...agents].sort((a, b) => b.title.length - a.title.length)) {
    const name = agent.title
      .trim()
      .toLowerCase()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_.+-])@${name}(?!${WORD})`, 'gu')

    if (!name || !pattern.test(rest)) continue
    ids.add(agent.sessionId)
    rest = rest.replace(pattern, ' ')
  }

  return ids
}

/** Who will answer a message, by the rule the server sends it with. */
export function whoAnswers(all: ChannelAgent[], { chips, text, repliedTo }: Addressing): Answering {
  const here = all.filter((agent) => !agent.inactiveGuest)

  if (here.length === 0) return { kind: 'people', agents: [] }
  const paused = (agent: ChannelAgent) => agent.groupPause?.paused === true
  const calls = chips.flatMap((chip) => /^agent:(wake|reference):(.+)$/u.exec(chip) ?? [])
  const picked =
    calls.length > 0
      ? new Set(chips.filter((c) => c.startsWith('agent:wake:')).map((c) => c.slice(11)))
      : named(text, here)

  if (repliedTo && here.some((agent) => agent.sessionId === repliedTo)) picked.add(repliedTo)
  if (calls.length === 0 && picked.size === 0) {
    const awake = here.filter((agent) => !paused(agent))

    return awake.length ? { kind: 'can', agents: awake } : { kind: 'paused', agents: here }
  }
  const called = here.filter((agent) => picked.has(agent.sessionId))
  const awake = called.filter((agent) => !paused(agent))

  if (awake.length) return { kind: 'only', agents: awake }

  return called.length ? { kind: 'paused', agents: called } : { kind: 'nobody', agents: [] }
}
