// What one turn shows in the window, and when: each time is an epoch in ms, comparable with the
// other processes of the same computer. Text counts once the frame that holds it was painted.
import type { Page } from 'playwright-core'

export type WindowTimes = {
  /** The Enter that sent the message. */
  submitted: number
  /** The message in the conversation. */
  bubble: number
  /** Each step forward of the reply on screen: the last piece shown, and when. */
  pieces: [number, number][]
  /** The reply over: no Stop button any more. */
  ended: number
}

/** Watches the turn marked `round`; resolves once its last piece shows and it is over. Arm it before sending. */
export async function watchTurn(page: Page, round: string, pieces: number) {
  const watching = page.evaluate(watch, { round, pieces })

  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  return () => watching
}

/** How long this window takes to paint a frame with nothing to do: the floor of every time above. */
export const idleFrames = (page: Page) =>
  page.evaluate(async () => {
    const times: number[] = []

    while (times.length < 60) {
      const asked = performance.now()

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          const { port1, port2 } = new MessageChannel()

          port1.onmessage = () => resolve()
          port2.postMessage(null)
        }),
      )
      times.push(performance.now() - asked)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }

    return times
  })

// Runs in the window, so it must be self-contained.
function watch({ round, pieces }: { round: string; pieces: number }): Promise<WindowTimes> {
  const now = () => performance.timeOrigin + performance.now()
  const seen: WindowTimes = { submitted: 0, bubble: 0, pieces: [], ended: 0 }
  const mark = new RegExp(`${round}p(\\d+)\\b`, 'g')
  let last = 0
  // After the frame's paint, not when the page changed.
  const painted = (then: (at: number) => void) =>
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel()

      port1.onmessage = () => then(now())
      port2.postMessage(null)
    })

  return new Promise((resolve) => {
    addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Enter') seen.submitted ||= performance.timeOrigin + event.timeStamp
      },
      { capture: true },
    )
    const observer = new MutationObserver((records) => {
      if (!seen.submitted) return
      const changed = records.flatMap((record) =>
        record.type === 'characterData' ? [record.target] : [...record.addedNodes],
      )

      for (const node of changed) {
        const text = node.textContent ?? ''

        if (!text.includes(round)) continue
        const element = node instanceof Element ? node : node.parentElement

        if (!element || element.closest('aside, [data-sidebar-row], [role="textbox"]')) continue
        if (!seen.bubble && text.includes(` ${round}`))
          painted((at) => {
            seen.bubble ||= at
          })
        const piece = Math.max(0, ...[...text.matchAll(mark)].map((match) => Number(match[1])))

        if (piece <= last) continue
        last = piece
        painted((at) => seen.pieces.push([piece, at]))
      }
      // A Bot's chat has no Stop: its reply is over once it shows.
      if (last >= pieces && !seen.ended && !document.querySelector('button[aria-label="Stop"]')) {
        seen.ended = now()
        observer.disconnect()
        painted(() => resolve(seen))
      }
    })

    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  })
}
