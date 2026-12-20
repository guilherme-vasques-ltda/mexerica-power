import { ContentMinimap } from './ContentMinimap'

import type { ReactNode } from 'react'

/** The scrolling pane of a long Markdown document, with its section map floating at the top. */
export function DocumentScroll({ content, children }: { content: string; children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
      <ContentMinimap content={content} />
      {children}
    </div>
  )
}
