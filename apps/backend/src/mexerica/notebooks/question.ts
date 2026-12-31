// A second, bounded lookup for a tool question. Keep every subject word:
// "Aurora Norte" must never become a search for "Aurora" OR "Norte".
import { terms } from './terms'
import { questionGroups, ticketCodes } from '../memory-question'

import type { Filter } from 'mongodb'
import type { NotebookEntry } from './entry'

function alternatives(choices: string[][]): Filter<NotebookEntry> {
  const single = new Set<string>()
  const clauses: Filter<NotebookEntry>[] = []

  for (const words of choices) {
    if (words.length === 1) single.add(words[0]!)
    else if (words.length > 1) clauses.push({ words: { $all: words } })
  }
  if (single.size) clauses.push({ words: { $in: [...single] } })

  return clauses.length === 1 ? clauses[0]! : { $or: clauses }
}

export function notebookQuestion(query: string): Filter<NotebookEntry> | undefined {
  const codes = ticketCodes(query)

  if (
    codes?.length === 1 &&
    /^(?:como ficou|qual (?:o )?status d[oa]|status d[oa]) (?:o )?(?:chamado |ticket )?[a-z]{2,12}-\d+[?.!]?$/iu.test(
      query,
    )
  )
    return { words: { $all: terms(codes[0]!) } }
  const groups = questionGroups(query)

  return groups.length ? { $and: groups.map(alternatives) } : undefined
}
