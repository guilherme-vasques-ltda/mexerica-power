import clsx from 'clsx'
import { ChevronLeft, ChevronRight, Pin, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import type { TopicTab } from './topicTabs'

// Main and topics live in two different panes. A keyboard move can remount this rail.
let firstClick: { bot: string; id: string; at: number; x: number; y: number } | undefined
let focus: { bot: string; id: string; until: number } | undefined

export function TopicRail({
  bot,
  tabs,
  active,
  select,
  rename,
  archive,
}: {
  bot: string
  tabs: TopicTab[]
  active: TopicTab
  select: (tab: TopicTab) => void
  rename: (tab: TopicTab) => void
  archive: (tab: TopicTab) => void
}) {
  const selected = useRef<HTMLButtonElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [offset, setOffset] = useState(0)
  const count = tabs.length - 1
  const overflow = width > 0 && count * 145 > width
  const slots = Math.max(1, Math.floor((width - 56) / 145))
  const index = tabs.indexOf(active)
  const rtl = () => rail.current && window.getComputedStyle(rail.current).direction === 'rtl'

  function scroll(direction: number) {
    const el = rail.current

    if (el) el.scrollBy({ left: (direction * (rtl() ? -1 : 1) * el.clientWidth) / slots })
  }
  useLayoutEffect(() => {
    const el = rail.current

    if (!el) return
    const host = el.parentElement

    if (!host) return
    const watch = new window.ResizeObserver(() => setWidth(host.clientWidth))

    watch.observe(host)

    return () => watch.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = rail.current

    if (!el) return
    if (index > 0)
      selected.current?.parentElement?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    else el.scrollLeft = 0
    setOffset(Math.round(Math.abs(el.scrollLeft)))
  }, [width, index, count, bot, active.id])
  useEffect(() => {
    if (focus?.bot === bot && focus.id === active.id && focus.until > Date.now()) {
      // The composer also requests a frame after switching sessions.
      let frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => {
          focus = undefined
          selected.current?.focus({ preventScroll: true })
        })
      })

      return () => window.cancelAnimationFrame(frame)
    }
  }, [count, bot, active.id])

  function item(tab: TopicTab, i: number) {
    const current = tab === active
    const remember = (target: TopicTab) => {
      focus = { bot, id: target.id, until: Date.now() + 2000 }
    }

    return (
      <div
        key={tab.id}
        className={clsx(
          'group relative flex h-full min-w-0 snap-start items-center',
          !tab.id && 'w-28 shrink-0 @max-[440px]:w-24',
          tab.id && (overflow ? 'shrink-0' : 'max-w-[190px]'),
        )}
        style={tab.id && overflow ? { width: `${String(100 / slots)}%` } : undefined}
      >
        <button
          ref={current ? selected : undefined}
          type="button"
          title={tab.id ? tab.name : t('Main conversation')}
          aria-current={current ? 'page' : undefined}
          aria-label={tab.pending ? `${tab.name} · ${t('Needs your decision')}` : undefined}
          onClick={(event) => {
            // Switching panes can replace the first button before the browser sends dblclick.
            const repeat =
              event.detail === 1 &&
              firstClick?.bot === bot &&
              firstClick.id === tab.id &&
              Date.now() - firstClick.at < 450 &&
              Math.abs(event.clientX - firstClick.x) < 5 &&
              Math.abs(event.clientY - firstClick.y) < 5

            firstClick = undefined
            if (tab.id && (event.detail === 2 || repeat)) rename(tab)
            else if (!current) {
              if (tab.id && event.detail === 1)
                firstClick = { bot, id: tab.id, at: Date.now(), x: event.clientX, y: event.clientY }
              select(tab)
            }
          }}
          onDoubleClick={() => {
            if (tab.id) rename(tab)
          }}
          onKeyDown={(e) => {
            if (e.altKey || e.metaKey || e.ctrlKey) return
            const step = rtl() ? -1 : 1
            const targets: Record<string, number> = {
              Home: 0,
              End: count,
              ArrowLeft: i - step,
              ArrowRight: i + step,
            }
            const next = targets[e.key]

            if (Object.hasOwn(targets, e.key)) {
              e.preventDefault()
              const target = tabs[(next + tabs.length) % tabs.length]

              if (target !== active) {
                remember(target)
                select(target)
              } else selected.current?.focus()
            } else if (e.key === 'Delete' && tab.id && !tab.archived) {
              e.preventDefault()
              remember(current ? (tabs[i + 1] ?? tabs[i - 1]) : active)
              archive(tab)
            }
          }}
          className={clsx(
            'flex h-9 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg ps-2.5 text-start outline-offset-[-2px] focus-visible:outline-line-focus',
            tab.id ? 'pe-8' : 'pe-1',
            current
              ? 'bg-state-hover font-semibold text-primary after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded after:bg-line-brand'
              : 'font-medium text-secondary hover:bg-state-hover',
          )}
        >
          {!tab.id && (
            <Pin aria-hidden size={14} className={clsx('shrink-0', current && 'text-link')} />
          )}
          {tab.pending && (
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-status-attention" />
          )}
          <bdi className="truncate">{tab.name}</bdi>
        </button>
        {tab.id && !tab.archived && (
          <IconButton
            icon={<X />}
            label={`${t('Archive')} · ${tab.name} · ${t('This device')}`}
            size="sm"
            className={clsx(
              'absolute end-1',
              !current && 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
            )}
            onClick={() => archive(tab)}
          />
        )}
      </div>
    )
  }

  return (
    <>
      {item(tabs[0], 0)}
      {count > 0 && <span className="h-4 w-px shrink-0 bg-line-control" />}
      <div className="flex h-full min-w-0 flex-1 items-center">
        <div
          ref={rail}
          onScroll={(e) => setOffset(Math.round(Math.abs(e.currentTarget.scrollLeft)))}
          className="flex h-full min-w-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-none motion-safe:scroll-smooth"
        >
          {tabs.slice(1).map((tab, i) => item(tab, i + 1))}
        </div>
        {overflow && (
          <>
            <IconButton
              label={t('Previous')}
              icon={<ChevronLeft className="rtl:rotate-180" />}
              disabled={offset <= 0}
              onClick={() => scroll(-1)}
            />
            <IconButton
              label={t('Next')}
              icon={<ChevronRight className="rtl:rotate-180" />}
              disabled={offset >= Math.round(((count - slots) * (width - 56)) / slots) - 1}
              onClick={() => scroll(1)}
            />
          </>
        )}
      </div>
      <span className="h-4 w-px shrink-0 bg-line-control" />
    </>
  )
}
