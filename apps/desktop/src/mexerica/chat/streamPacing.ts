// One short tick batches the deltas that arrive together into a single render.
// It is a render budget, not an animation, so reduced motion does not change it.
const FRAME_MS = 16

// Each redraw costs the whole answer again, so a growing answer redraws at most 20 times a second, as on iOS.
const REDRAW_MS = 50

/** How long new text waits: one tick after a pause, the rest of the step while text keeps coming. */
export function redrawDelay(sinceLastDraw: number): number {
  return Math.max(FRAME_MS, REDRAW_MS - sinceLastDraw)
}

const TRAILING_LINK = /!?\[[^\]\n]{0,200}(?:\](?:\([^)\n]*)?)?$/
const TRAILING_JOINER = /(?:[\uD800-\uDBFF]|\u200D)$/

// Everything that already arrived is ready to show, except a trailing Markdown
// link still being written (it would paint as raw brackets first) and half of
// an emoji. Once the turn has ended nothing is held back.
export function readyText(buffer: string, ending = false): { chunk: string; rest: string } {
  if (ending) return { chunk: buffer, rest: '' }
  const tail = buffer.slice(-512)
  const link = TRAILING_LINK.exec(tail)
  let start = link ? buffer.length - tail.length + link.index : buffer.length

  if (!link && TRAILING_JOINER.test(buffer)) start = buffer.length - 1

  return { chunk: buffer.slice(0, start), rest: buffer.slice(start) }
}

// A hidden window throttles chained timers, so text and the end of the turn
// would wait for the person to come back. Hidden means no pacing at all.
export function isWindowHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}
