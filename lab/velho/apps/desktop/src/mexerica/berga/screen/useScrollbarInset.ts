import { useContext, useLayoutEffect } from 'react'

import { BergaScreenContext } from './context'

/**
 * A transcript's scrollbar takes room the box below does not lose, so the messages would end
 * short of it. The box gives up the same room while the new screen is on.
 */
export function useScrollbarInset(
  composer: HTMLElement | null,
  sessionId: string | undefined,
  berga: boolean,
) {
  const active = useContext(BergaScreenContext) && berga

  useLayoutEffect(() => {
    if (!active || !composer) return
    // The kept-alive transcripts of other chats are hidden, so they have no width.
    const scroller = [
      ...(composer.parentElement?.querySelectorAll<HTMLElement>('[data-quote-scroll-root]') ?? []),
    ].find((element) => element.offsetWidth > 0)

    if (!scroller) return
    const measure = () => {
      const width = scroller.offsetWidth - scroller.clientWidth

      composer.style.setProperty('padding-inline-end', `${String(width)}px`)
    }
    // The scrollbar comes and goes with the content's height.
    const observer = new ResizeObserver(measure)

    for (const element of [scroller, ...scroller.children]) observer.observe(element)
    measure()

    return () => {
      observer.disconnect()
      composer.style.removeProperty('padding-inline-end')
    }
  }, [active, composer, sessionId])
}
