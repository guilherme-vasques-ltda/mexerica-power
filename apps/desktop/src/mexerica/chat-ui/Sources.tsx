import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { t } from '../../i18n'

import { SourceRow } from './SourceRow'
import { FOCUS_SOURCE_EVENT, focusSourceById, readSourceTooltip } from './sourcesHelpers'

import type { SourcesBlock } from '@mexerica/chat-ui'

const COMPACT_LIMIT = 3

/** Inline `[n]` citation marker button rendered inside prose when a matching source exists. */
export function SourceCitationButton({ id }: { id: number }) {
  const [tooltip, setTooltip] = useState<string | undefined>(undefined)

  const handleEnter = () => {
    setTooltip(readSourceTooltip(id))
  }

  return (
    <button
      type="button"
      data-source-citation={id}
      aria-label={t('Source {id}', { id })}
      title={tooltip}
      onMouseEnter={handleEnter}
      onFocus={handleEnter}
      onClick={() => focusSourceById(id)}
      className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-0.5 items-center justify-center rounded bg-surface-muted px-1 text-[11px] font-medium leading-none tabular-nums text-action-primary transition-colors hover:bg-action-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {id}
    </button>
  )
}

/** Compact expandable `sources@1` citation strip with privacy-first badges (no third-party favicons). */
export function Sources({ block }: { block: SourcesBlock }) {
  const { title, items } = block.props
  const [expanded, setExpanded] = useState(items.length <= COMPACT_LIMIT)
  const [highlightedId, setHighlightedId] = useState<number | null>(null)
  const itemRefs = useRef(new Map<number, HTMLLIElement>())
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const registerRef = (id: number, el: HTMLLIElement | null) => {
    if (el) itemRefs.current.set(id, el)
    else itemRefs.current.delete(id)
  }

  useEffect(() => {
    const onFocusSource = (event: Event) => {
      const id = (event as CustomEvent<{ id?: number }>).detail.id

      if (typeof id !== 'number' || !items.some((item) => item.id === id)) return
      setExpanded(true)
      setHighlightedId(id)
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = setTimeout(() => setHighlightedId(null), 2000)

      requestAnimationFrame(() => {
        const el = itemRefs.current.get(id)

        if (!el) return
        const reduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches

        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' })
      })
    }

    window.addEventListener(FOCUS_SOURCE_EVENT, onFocusSource)

    return () => {
      window.removeEventListener(FOCUS_SOURCE_EVENT, onFocusSource)
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
    }
  }, [items])

  const heading = title ?? t('Sources')
  const visible = expanded ? items : items.slice(0, COMPACT_LIMIT)
  const canToggle = items.length > COMPACT_LIMIT

  return (
    <section
      aria-label={heading}
      data-ui-block="sources"
      className="my-2.5 rounded-lg border border-line-control bg-surface-muted/50 px-3 py-2.5"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-secondary">
          <span>{heading}</span>
          <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-tertiary">
            {items.length}
          </span>
        </div>
        {canToggle && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-secondary hover:bg-surface-hover hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span>{expanded ? t('Hide') : t('Show all')}</span>
            {expanded ? (
              <ChevronUp aria-hidden="true" className="size-3.5" strokeWidth={2} />
            ) : (
              <ChevronDown aria-hidden="true" className="size-3.5" strokeWidth={2} />
            )}
          </button>
        )}
      </div>
      <ol className="space-y-1.5">
        {visible.map((item) => (
          <SourceRow
            key={item.id}
            item={item}
            highlighted={highlightedId === item.id}
            registerRef={registerRef}
          />
        ))}
      </ol>
    </section>
  )
}
