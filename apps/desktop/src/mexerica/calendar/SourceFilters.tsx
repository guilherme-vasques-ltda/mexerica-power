import clsx from 'clsx'
import { Bell, CalendarDays, ListTodo, Repeat, Send, Workflow } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { eventDotClasses } from '../../views/triggers/calendar/model'

import { sourceName } from './calendarData'
import { freshnessText } from './freshnessText'

import type { FreshSource } from './calendarFreshness'
import type { CalendarLayer, CalendarSource, CalendarSourceKind } from './calendarSources'

const layerIcons = {
  automations: Workflow,
  loops: Repeat,
  reminders: Bell,
  tasks: ListTodo,
  google: CalendarDays,
  posts: Send,
}

const groups: { kind: CalendarSourceKind; title: string }[] = [
  { kind: 'bot', title: t('Bots') },
  { kind: 'personal', title: t('Personal') },
  { kind: 'google', title: t('Google Calendar') },
  { kind: 'feed', title: t('Calendars by link') },
  { kind: 'place', title: t('Channels and groups') },
  { kind: 'other', title: t('Other') },
]

export type LayerOption = { layer: CalendarLayer; title: string; count: number }

/**
 * One box per kind of event (when there is more than one to show), then one per Bot, channel or
 * group, in the colour its events take on the grid.
 */
export function SourceFilters({
  sources,
  hidden,
  onChange,
  layers,
  hiddenLayers,
  onLayers,
  freshness,
  now,
}: {
  sources: CalendarSource[]
  hidden: ReadonlySet<string>
  onChange: (hidden: Set<string>) => void
  layers: LayerOption[]
  hiddenLayers: ReadonlySet<CalendarLayer>
  onLayers: (hidden: Set<CalendarLayer>) => void
  freshness?: ReadonlyMap<string, FreshSource>
  now: Date
}) {
  function toggleLayer(layer: CalendarLayer, shown: boolean) {
    const next = new Set(hiddenLayers)

    if (shown) next.delete(layer)
    else next.add(layer)
    onLayers(next)
  }

  function toggle(key: string, shown: boolean) {
    const next = new Set(hidden)

    if (shown) next.delete(key)
    else next.add(key)
    onChange(next)
  }

  return (
    <section
      aria-label={t('Filters')}
      className="flex flex-col gap-2 border-t border-line-control pt-3"
    >
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate ps-1 text-sm font-semibold text-primary">
          {t('Filters')}
        </h2>
        <Button
          variant="ghost"
          size="xs"
          disabled={!sources.length || sources.every((source) => !hidden.has(source.key))}
          onClick={() => onChange(new Set())}
        >
          {t('All')}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={!sources.length || sources.every((source) => hidden.has(source.key))}
          onClick={() => onChange(new Set(sources.map((source) => source.key)))}
        >
          {t('None')}
        </Button>
      </div>
      {layers.length > 1 && (
        <div role="group" aria-label={t('Show')} className="flex flex-col">
          <h3 className="px-1 pb-0.5 pt-1 text-xs font-medium text-secondary">{t('Show')}</h3>
          {layers.map(({ layer, title, count }) => {
            const Icon = layerIcons[layer]
            const shown = !hiddenLayers.has(layer)

            return (
              <label
                key={layer}
                className="flex min-h-8 motion-safe:transition-colors cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] hover:bg-state-hover"
              >
                <Checkbox checked={shown} onCheckedChange={(next) => toggleLayer(layer, next)} />
                <Icon aria-hidden className="size-3.5 shrink-0 text-secondary" />
                <span
                  className={clsx(
                    'min-w-0 flex-1 truncate',
                    shown ? 'text-primary' : 'text-tertiary',
                  )}
                >
                  {title}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-tertiary">{count}</span>
              </label>
            )
          })}
        </div>
      )}
      {!sources.length && <p className="px-1 text-xs text-tertiary">{t('No automations yet')}</p>}
      {groups.map(({ kind, title }) => {
        const rows = sources.filter((source) => source.kind === kind)

        if (!rows.length) return null

        return (
          <div key={kind} role="group" aria-label={title} className="flex flex-col">
            {kind !== 'other' && (
              <h3 className="px-1 pb-0.5 pt-1 text-xs font-medium text-secondary">{title}</h3>
            )}
            {rows.map((source) => {
              const shown = !hidden.has(source.key)
              const name = sourceName(source)
              const read = freshness?.get(source.key)
              const line = read && freshnessText(read, now)

              return (
                <label
                  key={source.key}
                  title={name}
                  className="flex min-h-8 motion-safe:transition-colors cursor-pointer items-center gap-2 rounded-md px-1 text-[13px] hover:bg-state-hover"
                >
                  <Checkbox checked={shown} onCheckedChange={(next) => toggle(source.key, next)} />
                  <span
                    aria-hidden
                    className={clsx(
                      'size-2.5 shrink-0 rounded-full',
                      eventDotClasses(source.color, true),
                      !shown && 'opacity-40',
                    )}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={clsx('truncate', shown ? 'text-primary' : 'text-tertiary')}>
                      {name}
                    </span>
                    {line && (
                      <span title={line.title} className="text-[11px] leading-4 text-tertiary">
                        {line.text}
                      </span>
                    )}
                  </span>
                  <span
                    aria-label={t('Scheduled items: {count}', { count: source.count })}
                    className="shrink-0 text-xs tabular-nums text-tertiary"
                  >
                    {source.count}
                  </span>
                </label>
              )
            })}
          </div>
        )
      })}
    </section>
  )
}
