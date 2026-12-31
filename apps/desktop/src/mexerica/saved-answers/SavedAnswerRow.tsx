import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { keptBy, placeLabel } from './places'
import { answerText } from './value'

import type { SavedAnswer } from '../../../shared/mexerica/saved-answers'

export function SavedAnswerRow({
  row,
  userId,
  project,
  paused,
  onChange,
  onDelete,
}: {
  row: SavedAnswer
  userId: string
  project: string | undefined
  /** Nothing can be changed then, only deleted. */
  paused: boolean
  onChange: () => void
  onDelete: () => void
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-control py-3">
      <div className="min-w-[220px] flex-1 break-words">
        <div dir="auto" className="text-secondary">
          {row.question}
        </div>
        {row.body && (
          <p dir="auto" className="line-clamp-3 text-[12.5px] text-secondary">
            {t('Details: {details}', { details: row.body })}
          </p>
        )}
        <div dir="auto" className="text-[14px] font-medium">
          {answerText(row.answer)}
        </div>
        <div className="text-[12px] text-tertiary">
          {placeLabel(row.scope, { agent: row.agentName, project })} · {keptBy(row, userId)}
        </div>
      </div>
      <div className="flex items-center gap-1">
        {!row.canManage ? (
          <span className="text-[12px] text-tertiary">{t('Read only|saved answer')}</span>
        ) : (
          <>
            {!paused && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('Change: {question}', { question: row.question })}
                onClick={onChange}
              >
                {t('Change|saved answer')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('Delete: {question}', { question: row.question })}
              onClick={onDelete}
            >
              {t('Delete|saved answer')}
            </Button>
          </>
        )}
      </div>
    </li>
  )
}
