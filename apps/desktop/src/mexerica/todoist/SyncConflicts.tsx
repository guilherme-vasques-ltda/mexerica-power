import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { todoistFieldName } from './copy'
import { versionText } from './names'

import type { TodoistConflict, TodoistResolve, TodoistSide } from '../../../shared/mexerica/todoist'

const sideName = (side: TodoistSide) => (side === 'mexerica' ? t('My tasks') : 'Todoist')

/** The same field changed on both sides: both versions, and the person keeps one. */
export function SyncConflicts({
  conflicts,
  busy,
  onKeep,
}: {
  conflicts: TodoistConflict[]
  busy: boolean
  onKeep: (answer: TodoistResolve) => void
}) {
  if (conflicts.length === 0) return null

  return (
    <div className="space-y-2">
      <p className="text-[12.5px] font-medium text-warning">
        {t('Changed on both sides. Choose which version stays.')}
      </p>
      <ul className="space-y-2">
        {conflicts.map((conflict) => (
          <li
            key={`${conflict.pairId}-${conflict.field}`}
            className="space-y-2 rounded-lg border border-line-control/60 px-3 py-2"
          >
            <p className="break-words text-[12.5px] text-main">
              {conflict.title} · {todoistFieldName(conflict.field)}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['mexerica', 'todoist'] as const).map((side) => (
                <div key={side} className="space-y-1.5">
                  <p className="text-[12px] text-tertiary">{sideName(side)}</p>
                  <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-[13px] text-main scrollbar-thin">
                    {versionText(conflict, conflict[side])}
                  </p>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={busy}
                    aria-label={t('Keep the version from {name}', { name: sideName(side) })}
                    onClick={() =>
                      onKeep({
                        pairId: conflict.pairId,
                        field: conflict.field,
                        token: conflict.token,
                        keep: side,
                      })
                    }
                  >
                    {t('Keep this one')}
                  </Button>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
