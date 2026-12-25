// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { DropOverlay } from './FileDropZone'

import type { PanelViewCtx } from './ctx'
import type { ReactNode } from 'react'

type ContentProps = {
  c: PanelViewCtx
  homePage: ReactNode
  conversationPage: ReactNode
}

export function PanelContent({ c, homePage, conversationPage }: ContentProps) {
  const {
    draggingFiles,
    onPanelDragEnter,
    onPanelDragLeave,
    onPanelDragOver,
    onPanelDrop,
    showingConversationPage,
  } = c

  return (
    <div
      // No bottom inset here: the composer at the foot of the panel carries
      // one that matches the content card's own, and a second one stacked on
      // top of it left the two columns ending on different lines.
      className="flex flex-col h-full min-w-0"
    >
      <div
        onDragEnter={onPanelDragEnter}
        onDragOver={onPanelDragOver}
        onDragLeave={onPanelDragLeave}
        onDrop={onPanelDrop}
        className="relative flex-1 min-h-0"
      >
        {/* Both pages stay mounted, keeping their drafts and scroll, and swap at once: a
            conversation opened from the home page shows as it is, without fading in (#4584). */}
        <section
          className={clsx(
            'absolute inset-0 flex flex-col min-h-0',
            showingConversationPage && 'invisible',
          )}
        >
          {homePage}
        </section>
        <section
          className={clsx(
            'absolute inset-0 flex flex-col min-h-0',
            !showingConversationPage && 'invisible',
          )}
        >
          {conversationPage}
        </section>
        {draggingFiles && <DropOverlay />}
      </div>
    </div>
  )
}
