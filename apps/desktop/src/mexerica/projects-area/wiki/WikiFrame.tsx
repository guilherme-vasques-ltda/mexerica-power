// The Wiki page covers the window: the drag strip, the index on the canvas and the sheet.
import './wiki.css'

import type { ReactNode } from 'react'

export function WikiFrame({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-surface-canvas text-main">
      <div className="titlebar-drag desk-titlebar-row shrink-0" />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {aside}
        <main
          className={`mt-1 me-2 mb-2 ${
            aside ? 'ms-1' : 'ms-2'
          } flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] bg-surface-sheet shadow-[shadow:var(--sheet-shadow)]`}
        >
          {children}
        </main>
      </div>
    </div>
  )
}
