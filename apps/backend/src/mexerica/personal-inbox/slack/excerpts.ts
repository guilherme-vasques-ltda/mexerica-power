// The start of the last message of each thread, per account, as it arrived. Lost on restart, and
// then the row shows the channel and the person.
import { memory } from './memory'
import { versionOf } from './text'

const KEPT_CHARS = 600

const excerpts = memory<{ ts: string; text: string }>(60 * 60_000, 2000)

/** A late delivery of an older message does not replace a newer excerpt. */
export function keepExcerpt(accountId: string, ref: string, ts: string, text: string, now: number) {
  const key = `${accountId}:${ref}`
  const kept = excerpts.get(key, now)

  if (kept && versionOf(kept.ts)! > versionOf(ts)!) return
  excerpts.set(key, { ts, text: text.slice(0, KEPT_CHARS) }, now)
}

export function excerptFor(accountId: string, ref: string, ts: string, now: number) {
  const kept = excerpts.get(`${accountId}:${ref}`, now)

  return kept?.ts === ts ? kept.text : undefined
}

export const forgetExcerpts = (accountId: string) => excerpts.forget(`${accountId}:`)

/** What a restart leaves, for the suites. */
export const dropExcerpts = () => excerpts.clear()
