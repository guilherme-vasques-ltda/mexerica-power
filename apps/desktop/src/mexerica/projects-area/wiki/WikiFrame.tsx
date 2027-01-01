// The Wiki page takes the whole workspace sheet: the index on the canvas and the book on its own sheet.
import './wiki.css'

import type { ReactNode } from 'react'

export function WikiFrame({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="wiki-frame flex h-full min-h-0 overflow-hidden p-px text-main">
      {aside}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] bg-surface-sheet shadow-[shadow:var(--sheet-shadow)]">
        {children}
      </main>
    </div>
  )
}
