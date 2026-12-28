// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import type { PanelViewCtx } from './ctx'
import type { ReactNode } from 'react'

export function PanelPageLayout({ c, content }: { c: PanelViewCtx; content: ReactNode }) {
  const { setPanelRoot, unbound } = c

  return (
    <div
      ref={setPanelRoot}
      tabIndex={-1}
      className={clsx(
        'flex min-h-0 min-w-0 flex-1 outline-none agent-page-layout',
        unbound ? 'bg-main' : 'bg-agentCanvas',
      )}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{content}</div>
    </div>
  )
}
