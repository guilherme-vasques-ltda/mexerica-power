// The card under a Bot's reply when the round changed files on this computer (MEP-1305).
import { FileDiff } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { runtimeIsExecuting } from '../../../lib/runtimeExecution'

import { fileCount } from '../../files/labels'

import { repliesOf } from './replyKeys'
import { blockText } from './skipCopy'
import { turnsOfReply } from './turnMatch'
import { openUndoPage } from './undoPage'
import { filesOf, turnsVersion, useTurns } from './useCheckpoints'

import type { Message, Tab } from '../../../components/agent/panel/model'

/** What a round did, in words: "2 created, 1 changed". */
function countsText(created: number, modified: number, deleted: number) {
  return [
    created && (created === 1 ? t('1 created') : t('{count} created', { count: created })),
    modified && (modified === 1 ? t('1 changed') : t('{count} changed', { count: modified })),
    deleted && (deleted === 1 ? t('1 deleted') : t('{count} deleted', { count: deleted })),
  ]
    .filter(Boolean)
    .join(', ')
}

export function ChangesCard({
  tab,
  message,
  onViewChanges,
}: {
  tab: Tab
  message: Message
  /** Opens what each file changed; left out until the app can show it. */
  onViewChanges?: (checkpointIds: string[]) => void
}) {
  const all = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const turns = turnsOfReply(tab.messages, message.id, all, repliesOf(tab.sessionId))

  if (turns.length === 0) return null
  const sum = (pick: (turn: (typeof turns)[number]) => number) =>
    turns.reduce((total, turn) => total + pick(turn), 0)
  const files = sum(filesOf)
  const undone = turns.every((turn) => turn.undone)
  const working = runtimeIsExecuting(tab.runtimeState)
  const ids = turns.map((turn) => turn.checkpointId)

  return (
    <section
      aria-label={t('Changes')}
      className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line-control/70 bg-surface-raised px-3 py-2.5"
    >
      <FileDiff aria-hidden className="h-4 w-4 shrink-0 text-secondary" />
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] font-medium text-main ${undone ? 'line-through' : ''}`}>
          {t('Changes')}
          <span className="font-normal text-tertiary"> · {fileCount(files)}</span>
        </p>
        <p className="mt-0.5 text-[12px] text-tertiary">
          {working && !undone
            ? blockText('active')
            : countsText(
                sum((t) => t.created),
                sum((t) => t.modified),
                sum((t) => t.deleted),
              )}
        </p>
      </div>
      {onViewChanges && (
        <Button variant="ghost" size="xs" onClick={() => onViewChanges(ids)}>
          {t('See changes')}
        </Button>
      )}
      {undone ? (
        <span className="text-[12px] text-tertiary">{t('Undone')}</span>
      ) : (
        <Button
          variant="secondary"
          size="xs"
          disabled={working}
          onClick={() => openUndoPage(tab.sessionId, ids)}
        >
          {t('Undo')}
        </Button>
      )}
    </section>
  )
}
