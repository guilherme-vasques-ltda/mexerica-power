import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { ListTree } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { extractDocumentHeadings, MIN_MINIMAP_ITEMS } from './extract'
import { useContentMinimapEnabled } from './preference'
import { activeIndexFor, documentTargets, findScrollContainer, JUMP_OFFSET } from './targets'

import type { MinimapItem } from './extract'
import type { KeyboardEvent, RefObject } from 'react'

export type ContentMinimapProps = {
  content: string
  scrollRef?: RefObject<HTMLElement | null>
}

const ITEM_SELECTOR = '[data-minimap-item]'

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function indentClass(level: MinimapItem['level']) {
  if (level === 2) return 'ps-4'
  if (level === 3) return 'ps-6'

  return 'ps-2'
}

function MinimapList({
  items,
  activeIndex,
  listRef,
  label,
  onKeyDown,
  onJump,
}: {
  items: MinimapItem[]
  activeIndex: number
  listRef: RefObject<HTMLElement | null>
  label: string
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onJump: (index: number) => void
}) {
  return (
    <nav
      ref={listRef}
      data-minimap-list=""
      aria-label={label}
      onKeyDown={onKeyDown}
      className="scrollbar-none max-h-[min(60vh,360px)] w-64 max-w-[calc(100vw-48px)] overflow-y-auto overscroll-contain"
    >
      {items.map((item, index) => {
        const active = index === activeIndex

        return (
          <button
            key={item.id}
            type="button"
            data-minimap-item={String(index)}
            aria-current={active ? 'location' : undefined}
            onClick={() => onJump(index)}
            className={clsx(
              'flex w-full items-start gap-2 rounded-md py-1.5 pe-2 text-start text-[13px] leading-5 outline-none transition-colors duration-150 ease-out motion-reduce:transition-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus',
              indentClass(item.level),
              active
                ? 'bg-state-selected font-medium text-main'
                : 'text-secondary hover:bg-state-hover hover:text-main',
            )}
          >
            <span aria-hidden className="flex h-5 shrink-0 items-center">
              <span
                className={clsx(
                  'size-1.5 rounded-full',
                  active ? 'bg-action-primary' : 'bg-transparent',
                )}
              />
            </span>
            <span className="min-w-0 flex-1 line-clamp-2">{item.title}</span>
          </button>
        )
      })}
    </nav>
  )
}

export function ContentMinimap({ content, scrollRef }: ContentMinimapProps) {
  const enabled = useContentMinimapEnabled()
  const items = useMemo(() => extractDocumentHeadings(content), [content])

  if (!enabled || items.length < MIN_MINIMAP_ITEMS) return null

  return <MinimapControl items={items} scrollRef={scrollRef} />
}

function MinimapControl({
  items,
  scrollRef,
}: {
  items: MinimapItem[]
  scrollRef?: RefObject<HTMLElement | null>
}) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const anchorRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLElement>(null)
  const targetsRef = useRef<(HTMLElement | null)[]>([])

  const getRoot = useCallback(
    () => scrollRef?.current ?? findScrollContainer(anchorRef.current),
    [scrollRef],
  )
  const itemKey = items.map((item) => `${item.id}:${item.title}:${String(item.level)}`).join('|')

  useEffect(() => {
    const root = getRoot()
    const targets = documentTargets(root, items)

    targetsRef.current = targets
    const sync = () => {
      const next = activeIndexFor(root, targets)

      if (next !== null) setActiveIndex((before) => (before === next ? before : next))
    }

    sync()
    if (!root) return
    root.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync)

    return () => {
      root.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- itemKey stands for items
  }, [itemKey, getRoot])

  const jumpTo = useCallback(
    (index: number) => {
      const root = getRoot()
      const target = targetsRef.current[index]

      setOpen(false)
      triggerRef.current?.focus()
      if (!root || !target) return
      const rootRect = root.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()

      root.scrollTo({
        top: root.scrollTop + (targetRect.top - rootRect.top) - JUMP_OFFSET,
        behavior: prefersReducedMotion() ? 'instant' : 'smooth',
      })
    },
    [getRoot],
  )

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR) ?? [])]
    const focused =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLButtonElement>(ITEM_SELECTOR)
        : null
    const current = focused ? buttons.indexOf(focused) : -1
    const last = buttons.length - 1
    const go = (next: number) => {
      event.preventDefault()
      buttons[Math.max(0, Math.min(last, next))]?.focus()
    }

    switch (event.key) {
      case 'ArrowDown':
        go(current < 0 ? activeIndex : current + 1)
        break
      case 'ArrowUp':
        go(current < 0 ? activeIndex : current - 1)
        break
      case 'Home':
        go(0)
        break
      case 'End':
        go(last)
        break
      case 'Enter':
        event.preventDefault()
        jumpTo(current >= 0 ? current : activeIndex)
        break
      case 'Escape':
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
        break
    }
  }

  const label = t('Document sections')

  return (
    <div
      ref={anchorRef}
      data-minimap-anchor=""
      className="pointer-events-none sticky top-3 z-10 h-0"
    >
      <div className="relative flex justify-end pe-3">
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger
            ref={triggerRef}
            data-minimap-trigger=""
            render={
              <IconButton
                label={label}
                icon={<ListTree className="h-3.5 w-3.5" aria-hidden />}
                size="md"
                className="pointer-events-auto rounded-lg border border-line-control/60 bg-surface-raised text-tertiary shadow-[shadow:var(--surface-shadow)]"
              />
            }
          />
          <Popover.Portal>
            <Popover.Positioner
              side="bottom"
              align="end"
              sideOffset={6}
              collisionPadding={12}
              className="z-floating"
            >
              <Popover.Popup
                data-minimap-card=""
                aria-label={label}
                initialFocus={() => {
                  const buttons =
                    listRef.current?.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR)

                  return buttons?.[activeIndex] ?? buttons?.[0] ?? listRef.current ?? true
                }}
                style={{ transformOrigin: 'var(--transform-origin)' }}
                className="t-dropdown is-open max-w-[calc(100vw-24px)] rounded-lg border border-line-control/60 bg-surface-raised p-1 shadow-[shadow:var(--surface-shadow)] outline-none"
              >
                <MinimapList
                  items={items}
                  activeIndex={activeIndex}
                  listRef={listRef}
                  label={label}
                  onKeyDown={handleKeyDown}
                  onJump={jumpTo}
                />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </div>
  )
}
