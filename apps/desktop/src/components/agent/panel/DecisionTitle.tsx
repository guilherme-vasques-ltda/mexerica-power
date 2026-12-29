import clsx from 'clsx'
import { useLayoutEffect, useRef, useState } from 'react'

import type { ReactNode } from 'react'

/**
 * A question as its card's title: one line, or two with `wrap`, cut with an ellipsis. A cut one
 * shows in full on hover, and stays open in full once clicked, so a long
 * question asked before the one-line limit loses nothing. An optional `source`
 * names who asked or the subject above the heading in quiet sentence case.
 */
export function DecisionTitle({
  as: Tag = 'h3',
  className,
  source,
  wrap = false,
  children,
}: {
  as?: 'h1' | 'h3'
  className?: string
  source?: ReactNode
  wrap?: boolean
  children: string
}) {
  const ref = useRef<HTMLHeadingElement>(null)
  const [cut, setCut] = useState(false)
  const [open, setOpen] = useState(false)
  const showSource = typeof source === 'string' ? source.trim().length > 0 : Boolean(source)

  useLayoutEffect(() => {
    const el = ref.current

    if (el && !open)
      setCut(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
  }, [children, open])

  const heading = (
    <Tag
      ref={ref}
      title={cut && !open ? children : undefined}
      onClick={cut && !open ? () => setOpen(true) : undefined}
      className={clsx(
        'selectable',
        open ? 'whitespace-pre-wrap break-words' : wrap ? 'line-clamp-2 break-words' : 'truncate',
        cut && !open && 'cursor-pointer',
        className,
      )}
    >
      {children}
    </Tag>
  )

  if (!showSource) return heading

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-tertiary">
        {typeof source === 'string' ? <span className="truncate">{source}</span> : source}
      </div>
      {heading}
    </div>
  )
}
