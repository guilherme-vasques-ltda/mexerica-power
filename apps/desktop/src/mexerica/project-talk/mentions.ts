// The @ of the message box: which Agents a text cites, and what is being typed after an @.

export type Citable = { id: string; name: string }

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

/** Matches any of the names after an @, the longest first so that one never reads as another. */
export function mentionPattern(names: readonly string[]) {
  const known = names.filter(Boolean).toSorted((a, b) => b.length - a.length)

  return new RegExp(
    `(@(?:${[...known.map(escaped), '[\\p{L}\\p{N}_]+'].join('|')})(?![\\p{L}\\p{N}_]))`,
    'giu',
  )
}

/** The ids the text cites, in the order the Agents are given. */
export function citedIn(agents: readonly Citable[], text: string): string[] {
  const named = new Set(
    text
      .split(mentionPattern(agents.map((agent) => agent.name)))
      .filter((part) => part.startsWith('@'))
      .map((part) => part.slice(1).toLocaleLowerCase()),
  )

  return agents
    .filter((agent) => named.has(agent.name.toLocaleLowerCase()))
    .map((agent) => agent.id)
}

/** What was typed after an @ that ends where the caret is, or null. */
export function typedAt(text: string, caret: number) {
  const found = /(?:^|\s)@([^@\s]*)$/u.exec(text.slice(0, caret))

  return found ? { query: found[1]!, from: caret - found[1]!.length - 1 } : null
}
