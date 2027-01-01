// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const letters = (text: string) => Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)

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
