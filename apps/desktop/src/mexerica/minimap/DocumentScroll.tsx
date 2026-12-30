import { useLayoutEffect, useRef } from 'react'

import { ContentMinimap } from './ContentMinimap'
import {
  captureDocumentPosition,
  getDocumentPosition,
  rememberDocumentPosition,
  restoreDocumentPosition,
} from './documentPosition'

import type { ReactNode } from 'react'

/** The scrolling pane of a long Markdown document, with its section map floating at the top. */
export function DocumentScroll({
  content,
  children,
  positionKey,
}: {
  content: string
  children: ReactNode
  positionKey?: string
}) {
  const scroller = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const root = scroller.current
    const blocks = root?.querySelector('article > .message-response > div')?.children

    if (!root || !blocks || !positionKey) return
    const saved = getDocumentPosition(positionKey)
    let awaitingLayout = saved !== undefined
    let frame = 0
    const remember = () => {
      if (awaitingLayout) return
      const position = captureDocumentPosition(root, blocks)

      if (position) rememberDocumentPosition(positionKey, position)
    }
    const onScroll = () => {
      if (root.scrollTop !== 0 && awaitingLayout) {
        // Explicit navigation that got here first wins.
        awaitingLayout = false
        observer?.disconnect()
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(remember)
    }
    const restore = () => {
      if (!saved || !awaitingLayout || !root.clientHeight || !blocks.length) return
      if (root.scrollTop === 0) restoreDocumentPosition(root, blocks, saved)
      awaitingLayout = false
      observer?.disconnect()
    }
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(restore)

    restore()
    if (awaitingLayout) observer?.observe(root)
    root.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      cancelAnimationFrame(frame)
      root.removeEventListener('scroll', onScroll)
      observer?.disconnect()
      remember()
    }
  }, [positionKey])

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto scrollbar-thin">
      <ContentMinimap content={content} />
      {children}
    </div>
  )
}
