// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Wiki search without an index of words (MEP-427): titles, then the published text read live.
import { ticketCodes } from '../memory-question'
import { singularPortuguese, withoutPlural } from '../portuguese-terms'

import { readContent } from './storage'

import type { Actor } from './access'
import type { BotStorageContext } from '../bot-storage/files'
import type { DocumentRow, Revision } from './storage'

/** The words of a text as the Wiki search compares them: no accents, lower case, singular. */
export function words(text: string) {
  const tokens =
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []

  return new Set(tokens.map((word) => singularPortuguese(word) ?? withoutPlural(word)))
}

// Don't assemble a reference from the year of a different policy and a project
// code in the title. Keep the normal all-words rule for the rest of the query.
export function wikiMatcher(query: string) {
  const required = [...words(query)]
  const codes = ticketCodes(query, true)

  return (text: string) => {
    if (!required.length) return false
    if (codes) {
      const found = ticketCodes(text, true)

      if (!found || !codes.every((code) => found.includes(code))) return false
    }
    const found = words(text)

    return required.every((word) => found.has(word))
  }
}

/** How often one person or bot may read published text in a minute; past it, titles only. */
const LIVE_PER_MINUTE = 10
const recent = new Map<string, number[]>()
let nextSweep = 0

export function allowLive(who: string, now = Date.now()) {
  const kept = (recent.get(who) ?? []).filter((at) => now - at < 60_000)

  // Preserve every live caller's window even when the map is full.
  if (recent.size >= 10_000 && now >= nextSweep) {
    nextSweep = now + 1_000
    for (const [key, times] of recent)
      if (times.every((time) => now - time >= 60_000)) recent.delete(key)
  }
  if (recent.size >= 10_000 && !recent.has(who)) return false
  if (kept.length >= LIVE_PER_MINUTE) {
    recent.set(who, kept)

    return false
  }
  recent.set(who, [...kept, now])

  return true
}

// A published file never changes (its id names one hash), so its text may be reused for a short
// while. Kept in memory only, small and brief: never written anywhere.
const CACHE_MS = 5 * 60_000
const CACHE_CHARS = 4_000_000
const cache = new Map<string, { text: string; at: number }>()
let cached = 0

async function publishedText(ctx: BotStorageContext, teamId: string, rev: Revision) {
  const key = `${teamId}:${rev.fileId}`
  const hit = cache.get(key)

  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text
  const text = await readContent(ctx, teamId, rev)

  if (hit) cached -= hit.text.length
  cache.delete(key)
  for (const [old, entry] of cache) {
    if (cached + text.length <= CACHE_CHARS && Date.now() - entry.at < CACHE_MS) break
    cache.delete(old)
    cached -= entry.text.length
  }
  if (text.length <= CACHE_CHARS) {
    cache.set(key, { text, at: Date.now() })
    cached += text.length
  }

  return text
}

/** How many published pages one search reads, and how many at once (MEP-427). */
const WIKI_READS = 50
const WIKI_PARALLEL = 8

/** How many pages a search judged by title alone, their text out of reach or past the limits. */
export type Coverage = { unread: number }

// The server keeps no words of the Wiki (MEP-427). A search matches the published title and then
// reads the published text of the newest pages from where they live, without keeping it. A page
// whose text is out of reach (a computer that is off) can still match by its title.
export async function wikiMatches(
  ctx: BotStorageContext,
  actor: Actor,
  rows: DocumentRow[],
  query: string,
  coverage: Coverage = { unread: 0 },
) {
  const has = wikiMatcher(query)
  const live = allowLive(`${actor.teamId}:${actor.botId ?? actor.userId}`)
  const titled = new Set(rows.filter((row) => has(row.published!.title)).map((row) => row._id))
  const rest = rows
    .filter((row) => !titled.has(row._id))
    .sort((a, b) => b.published!.createdAt.localeCompare(a.published!.createdAt))
    .slice(0, live ? WIKI_READS : 0)

  coverage.unread = rows.length - titled.size - rest.length
  for (let at = 0; at < rest.length; at += WIKI_PARALLEL)
    await Promise.all(
      rest.slice(at, at + WIKI_PARALLEL).map(async (row) => {
        const text = await publishedText(ctx, actor.teamId, row.published!).catch(() => {
          coverage.unread += 1

          return ''
        })

        if (has(`${row.published!.title} ${text}`)) titled.add(row._id)
      }),
    )

  return rows.filter((row) => titled.has(row._id))
}
