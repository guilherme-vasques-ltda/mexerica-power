/** What the watch needs from a frame: Electron's WebFrameMain has it all. */
export type Frame = {
  name: string
  osProcessId: number
  executeJavaScript(code: string): Promise<unknown>
}

export type Page = { frames(): Frame[]; restarted(): void }

type Watched = {
  page: Page
  name: string
  since: number
  /** It answered after it had time to draw, so it is not what holds the process. */
  drawn: boolean
  close: ((stuck: boolean) => void) | undefined
}

export type Timing = { every: number; answer: number; grace: number; draw: number; restart: number }

const TIMING: Timing = { every: 1_000, answer: 4_000, grace: 1_000, draw: 1_500, restart: 300 }

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Closes a preview that stopped answering. The isolated frames of a window share one process, so the
 * whole process is closed and the other frames are drawn again in a new one.
 */
export function previewWatch(
  { closeProcess, pages }: { closeProcess: (pid: number) => boolean; pages: () => Page[] },
  timing: Timing = TIMING,
) {
  const watched = new Set<Watched>()
  const closing = new Set<number>()
  const find = ({ page, name }: Watched) => page.frames().find((frame) => frame.name === name)

  /** Any reply will do, even the refusal of a frame that runs no script. */
  async function answers(frame: Frame, item: Watched): Promise<boolean> {
    const state = { answered: false }
    const heard = () => {
      state.answered = true
    }
    const reply = frame.executeJavaScript('0').then(heard, heard)

    // A frame that is still loading may change process, and the old one never replies.
    for (let left = timing.answer; left > 0 && !state.answered; left -= timing.every) {
      await Promise.race([reply, wait(Math.min(left, timing.every))])
      if (find(item)?.osProcessId !== frame.osProcessId) return false
    }
    // After the computer sleeps, the time is up before the frame had a chance.
    if (!state.answered) await Promise.race([reply, wait(timing.grace)])

    return state.answered
  }

  function finish(item: Watched, stuck: boolean) {
    watched.delete(item)
    item.close?.(stuck)
    item.close = undefined
  }

  async function restart(pid: number) {
    const inside = [...watched].filter((item) => find(item)?.osProcessId === pid)

    // Another preview of the same process already had it closed.
    if (inside.length === 0 || closing.has(pid)) return
    const undrawn = inside.filter((item) => !item.drawn)
    const names = new Set(inside.map((item) => item.name))
    const others = pages().some((page) =>
      page.frames().some((frame) => frame.osProcessId === pid && !names.has(frame.name)),
    )

    // Every preview was drawn: what runs in the other frames holds the process, and may still end.
    if (undrawn.length === 0 && others) return
    const latest = inside.toSorted((a, b) => b.since - a.since).slice(0, 1)
    const touched = pages().filter((page) => page.frames().some((f) => f.osProcessId === pid))

    if (!closeProcess(pid)) return
    closing.add(pid)
    for (const item of undrawn.length > 0 ? undrawn : latest) finish(item, true)
    await wait(timing.restart)
    for (const page of touched) page.restarted()
    closing.delete(pid)
  }

  async function follow(item: Watched) {
    let missing = 0

    while (item.close) {
      await wait(timing.every)
      const frame = find(item)

      if (!frame) {
        missing += 1
        if (missing > 2) finish(item, false)
        continue
      }
      missing = 0
      const asked = Date.now()

      const answered = await answers(frame, item)

      if (find(item)?.osProcessId !== frame.osProcessId) continue
      if (answered) item.drawn ||= asked - item.since >= timing.draw
      else await restart(frame.osProcessId)
    }
  }

  return (page: Page, name: string): Promise<boolean> =>
    new Promise((close) => {
      const item: Watched = { page, name, since: Date.now(), drawn: false, close }

      watched.add(item)
      void follow(item)
    })
}
