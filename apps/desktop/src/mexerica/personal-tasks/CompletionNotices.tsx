import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import type { Item } from './contract'
import type { usePersonalTasks } from './usePersonalTasks'

export function CompletionNotices({
  tasks,
  task,
  onOpen,
  blocked,
}: {
  tasks: ReturnType<typeof usePersonalTasks>
  task?: Item
  onOpen?: (task: Item) => void
  blocked: boolean
}) {
  useClockPresentation()
  if (tasks.load.kind !== 'ready' || !tasks.load.features.has('completionNotices')) return null
  const { items, completionNotices = [] } = tasks.load.snapshot
  const change = (item: Item, enabled: boolean) =>
    void tasks.submit({ kind: 'item.completion_notice', id: item.id, baseRev: item.rev, enabled })

  if (!onOpen) {
    const current = task && items.find(({ id }) => id === task.id)

    if (!current || current.completedAt || current.archivedAt || current.type === 'appointment')
      return null
    const notice = completionNotices.find(({ taskId }) => taskId === current.id)

    if (notice?.completedAt) return null

    const label = t('Notify me when this task is done')

    return (
      <div className="flex items-center justify-between gap-3 border-t border-line-control pt-3 text-sm">
        <span>{label}</span>
        <Switch
          label={label}
          checked={Boolean(notice)}
          disabled={blocked}
          onChange={(enabled) => change(current, enabled)}
        />
      </div>
    )
  }
  const ready = completionNotices.flatMap(({ taskId, completedAt }) => {
    const item = completedAt ? items.find(({ id }) => id === taskId) : undefined

    return item && completedAt ? [{ item, completedAt }] : []
  })

  if (ready.length === 0) return null

  return (
    <ul className="max-h-52 space-y-2 overflow-y-auto text-sm" aria-live="polite">
      {ready
        .toSorted((a, b) => b.completedAt.localeCompare(a.completedAt))
        .map(({ item, completedAt }) => (
          <li key={item.id} className="personal-task-notice flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 break-words">
              {t('Task completed')} · <bdi>{item.title}</bdi>
              <time className="block text-xs text-secondary" dateTime={completedAt}>
                {clockLabel(completedAt, { dateStyle: 'short', timeStyle: 'short' })}
              </time>
            </span>
            <Button type="button" size="xs" variant="secondary" onClick={() => onOpen(item)}>
              {t('Open')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={blocked}
              onClick={() => change(item, false)}
            >
              {t('Dismiss')}
            </Button>
          </li>
        ))}
    </ul>
  )
}
