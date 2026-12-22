import type { OutsideSpan } from '../outside-content'

/**
 * Where the event's words are in a message its owner edited. What stays the same before and after
 * the change keeps its place; an event value the change touches stays outside text to its end, so
 * an edit never turns the event's words into the owner's.
 */
export function editedSpans(
  before: string,
  after: string,
  spans: readonly OutsideSpan[],
): OutsideSpan[] {
  const shortest = Math.min(before.length, after.length)
  let head = 0

  while (head < shortest && before[head] === after[head]) head++
  let tail = 0

  while (
    tail < shortest - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++
  const changedTo = before.length - tail
  const shift = after.length - before.length

  return spans.flatMap(([start, end]) => {
    const from = start <= head ? start : start >= changedTo ? start + shift : head
    const to = end <= head ? end : end >= changedTo ? end + shift : after.length - tail

    return to > from ? [[from, to] as OutsideSpan] : []
  })
}

export const shiftSpans = (spans: readonly OutsideSpan[], by: number): OutsideSpan[] =>
  spans.map(([start, end]) => [start + by, end + by])
