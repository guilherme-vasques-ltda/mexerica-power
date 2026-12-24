import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'

import { SectionFold } from './section-fold'

import type { ReactNode, Ref } from 'react'

/** A titled section behind its own heading. What was opened once stays mounted, with its edits. */
export function FoldedSection({
  title,
  tag,
  action,
  start,
  flush = false,
  ref,
  children,
}: {
  title: string
  tag?: ReactNode
  action?: ReactNode
  start: 'open' | 'closed'
  /** The content brings its own side padding. */
  flush?: boolean
  ref?: Ref<HTMLElement>
  children: ReactNode
}) {
  const [open, setOpen] = useState(start === 'open')
  const [seen, setSeen] = useState(open)

  return (
    <section
      ref={ref}
      aria-label={title}
      className="overflow-hidden rounded-xl border border-line-control"
    >
      <Collapsible.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) setSeen(true)
        }}
      >
        <div className="flex items-center">
          <h3 className="min-w-0 flex-1">
            <Collapsible.Trigger className="group flex w-full items-center gap-2 px-3.5 py-3 text-start text-[13px] font-medium text-main outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus motion-reduce:transition-none">
              <span className="min-w-0 flex-1">{title}</span>
              {tag}
              <ChevronDown
                aria-hidden
                className="size-4 shrink-0 text-tertiary transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
              />
            </Collapsible.Trigger>
          </h3>
          {open && action && <div className="shrink-0 pe-2">{action}</div>}
        </div>
        <Collapsible.Panel keepMounted={seen} className="t-acc-collapsible">
          <div className={clsx('pb-3', !flush && 'px-3.5')}>
            <SectionFold value={null}>{children}</SectionFold>
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  )
}
