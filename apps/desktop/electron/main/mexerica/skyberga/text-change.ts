// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const letters = (text: string) => Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)

const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')

/** Whether a field has what was typed in it, also when it changed the quotes or put a phone in its format. */
export const shows = (text: string, typed: string) => bare(text).includes(bare(typed))

/** Where to write in `was` for it to become `wanted`. Something is always written, as erasing alone is not. */
export function stretch(was: string, wanted: string) {
  const { at, length, old: words } = changed(wanted, was)

  if (words || !length) return { at, length }
  const last = letters(wanted.slice(0, at)).at(-1)

  return last
    ? { at: at - last.length, length: length + last.length }
    : { at, length: length + (letters(wanted.slice(at))[0]?.length ?? 0) }
}

/** Whether `now` is what a replacement cut short leaves: the rest as it was, and the start of the new words. */
export function cutShort(
  before: string,
  after: string,
  { at, length }: { at: number; length: number },
  now: string,
) {
  const tail = before.slice(at + length)

  return (
    now.length >= at + tail.length &&
    now.startsWith(before.slice(0, at)) &&
    now.endsWith(tail) &&
    after.slice(at, after.length - tail.length).startsWith(now.slice(at, now.length - tail.length))
  )
}

/** The one stretch of `after` that took the place of `old`. Never half of an accented letter or emoji. */
export function changed(before: string, after: string) {
  const was = letters(before)
  const now = letters(after)
  const most = Math.min(was.length, now.length)
  let start = 0
  let end = 0

  while (start < most && was[start] === now[start]) start++
  while (end < most - start && was.at(-1 - end) === now.at(-1 - end)) end++

  return {
    at: now.slice(0, start).join('').length,
    length: now.slice(start, now.length - end).join('').length,
    old: was.slice(start, was.length - end).join(''),
  }
}
