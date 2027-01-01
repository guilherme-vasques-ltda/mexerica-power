import type { ReactNode } from 'react'

/**
 * Message, attachment and send controls. Model settings sit below the card.
 */
export function ComposerCard({
  editor,
  suggestion,
  attach,
  tools,
  send,
}: {
  editor: ReactNode
  suggestion?: ReactNode
  attach: ReactNode
  tools: ReactNode
  send: ReactNode
}) {
  return (
    <div className="composer-two-lines flex flex-col gap-1.5">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
        {suggestion}
        <div className="col-start-1 row-start-2 flex min-w-0 px-1.5">{editor}</div>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        {attach}
        <div className="@container flex min-w-0 flex-1 flex-wrap items-center gap-1 text-xs text-secondary">
          {tools}
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-1">{send}</div>
      </div>
    </div>
  )
}
