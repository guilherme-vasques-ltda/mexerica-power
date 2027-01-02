// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { scheduleSummary } from '../../views/triggers/cron'

import { nextRunLine } from './nextRunLine'

import type { useAutomationCoauthor } from './useAutomationCoauthor'

const options = (teamId: string) => ({
  queryKey: [...queryKeys.team(teamId), 'automation-draft-offer'] as const,
  queryFn: () => window.api.mexericaAutomationDraftOffered(),
  retry: false,
})

export function AutomationDraftPrompt({
  teamId,
  available,
  destination,
  draft,
}: {
  teamId: string
  available: boolean
  /** The title of the chosen conversation, shown beside the schedule to confirm. */
  destination?: string
  draft: ReturnType<typeof useAutomationCoauthor>
}) {
  const offer = useQuery(options(teamId), queryClient)
  const field = useRef<HTMLTextAreaElement>(null)

  if (offer.data !== true) return null
  const preview = draft.preview && {
    triggerType: 'cron' as const,
    cronExpression: draft.preview.expression,
    timeZone: draft.preview.zone,
  }

  return (
    <div className="space-y-2 rounded-lg bg-surface-muted p-3">
      <label className="block space-y-1 text-secondary">
        <span>{t('Description')}</span>
        <textarea
          ref={field}
          className={`${fieldClass} block min-h-16 resize-y py-2`}
          value={draft.goal}
          maxLength={2400}
          onChange={(event) => draft.setGoal(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {!draft.goal && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              draft.setGoal(
                t(
                  'Every Monday at 9:00, summarize my overdue orders in this conversation. Do not send anything to the team.',
                ),
              )
              field.current?.focus()
            }}
          >
            {t('Use example')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!available || !draft.goal.trim() || draft.writing}
          onClick={() => void draft.ask()}
        >
          {t('Ask the Bot')}
        </Button>
        {draft.writing && (
          <>
            <p role="status">{t('Writing…')}</p>
            <Button type="button" size="sm" variant="ghost" onClick={draft.cancel}>
              {t('Cancel')}
            </Button>
          </>
        )}
      </div>
      {preview && (
        <div className="space-y-1 text-xs text-secondary">
          <p>
            {t('Schedule')} · {t('Suggested by the Bot')}
          </p>
          <p>{scheduleSummary(preview)}</p>
          <p>{nextRunLine(preview, preview.timeZone)}</p>
          {destination && (
            <p>
              {t('Conversation')} · {destination}
            </p>
          )}
          <Button type="button" size="sm" variant="secondary" onClick={draft.applySchedule}>
            {t('Apply')}
          </Button>
        </div>
      )}
    </div>
  )
}
