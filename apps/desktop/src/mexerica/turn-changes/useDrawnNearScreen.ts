// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

const DRAWN_AT_ONCE_CHARS = 30_000
const DRAW_EVENT = 'mexerica:draw-file'

/** How many files, from the first, to draw at once: every one of an ordinary change. */
export function filesDrawnAtOnce(files: { patch?: string | null }[]) {
  let size = 0
  const next = files.findIndex((file) => {
    const waits = size > DRAWN_AT_ONCE_CHARS

    size += file.patch?.length ?? 0

    return waits
  })

  return next < 0 ? files.length : next
}

/** Turns true when the file first comes within two screens of view, and stays true. */
export function useDrawnNearScreen(atOnce: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(atOnce)

  useEffect(() => {
    const file = ref.current

    if (drawn || !file) return
    const draw = () => setDrawn(true)
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) draw()
      },
      // The files scroll inside the window, so the margin has to grow their list, not the window.
      { scrollMargin: '2000px 0px' },
    )

    observer.observe(file)
    file.addEventListener(DRAW_EVENT, draw)

    return () => {
      observer.disconnect()
      file.removeEventListener(DRAW_EVENT, draw)
    }
  }, [drawn])

  return { ref, drawn }
}

/** Draws what will be on screen first: a file that grows after the jump would push it away. */
export function jumpToFile(file: HTMLElement) {
  flushSync(() => {
    file.previousElementSibling?.dispatchEvent(new Event(DRAW_EVENT))
    let room = window.innerHeight

    for (let next: Element | null = file; next && room > 0; next = next.nextElementSibling) {
      next.dispatchEvent(new Event(DRAW_EVENT))
      room -= next.clientHeight
    }
  })
  file.scrollIntoView({ block: 'start' })
}
