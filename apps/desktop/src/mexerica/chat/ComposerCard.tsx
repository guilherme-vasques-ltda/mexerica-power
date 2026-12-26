import type { ReactNode } from 'react'

/**
 * Message, attachment and send controls. Model settings sit below the card.
 */
export function ComposerCard({
  editor,
  attach,
  tools,
  send,
}: {
  editor: ReactNode
  attach: ReactNode
  tools: ReactNode
  send: ReactNode
}) {
  return (
    <div className="composer-two-lines flex flex-col gap-1.5">
      <div className="flex min-w-0 px-1.5">{editor}</div>
      <div className="flex min-w-0 items-center gap-1">
        {attach}
        <div className="@container flex min-w-0 flex-1 items-center gap-1 text-xs text-secondary">
          {tools}
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-1">{send}</div>
      </div>
    </div>
  )
}
