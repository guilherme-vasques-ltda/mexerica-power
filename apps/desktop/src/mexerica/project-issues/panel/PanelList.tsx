// The open issues by state, in the order of the full list.
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { groupIssues } from '../model'
import { StartDialog } from '../page/StartDialog'
import { useIssueData, useOnline } from '../useIssueData'

import { PanelRow } from './PanelRow'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'
import type { Choices } from '../model'
import type { Where } from '../queries'

const OPEN: Choices = { tab: 'all', chips: [], q: '', showDone: false }

export function PanelList({
  at,
  canWrite,
  onOpenIssues,
  onOpenTask,
}: {
  at: Where
  canWrite: boolean
  onOpenIssues: (issueId?: string) => void
  onOpenTask: (sessionId: string) => void
}) {
  const data = useIssueData(at, OPEN)
  const online = useOnline()
  const [starting, setStarting] = useState<Issue>()
  const groups = groupIssues(data.top, 'state', data.meta.data)
  const starts = canWrite && online

  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto px-2 py-1 scrollbar-thin">
        {!data.list.data ? (
          data.list.isError ? (
            <div className="grid justify-items-center gap-3 py-8">
              <p className="text-[13px] text-secondary">{t('Could not load the issues')}</p>
              <Button size="sm" onClick={() => void data.list.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          ) : (
            <p role="status" className="px-2 py-2 text-[13px] text-tertiary">
              {t('Loading…')}
            </p>
          )
        ) : !groups.length ? (
          <p className="px-2 py-8 text-center text-[13px] text-secondary">{t('No open issues')}</p>
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-label={group.state?.name}>
              <h3 className="px-2 pb-1 pt-3 text-[13px] font-semibold text-main">
                {group.state?.name}
              </h3>
              <ul>
                {group.issues.map((issue) => {
                  const task = data.byIssue.get(issue.id)?.[0]

                  return (
                    <PanelRow
                      key={issue.id}
                      issue={issue}
                      task={task}
                      running={Boolean(task && data.running.has(task.sessionId))}
                      onOpen={() => onOpenIssues(issue.id)}
                      onStart={starts ? () => setStarting(issue) : undefined}
                    />
                  )
                })}
              </ul>
            </section>
          ))
        )}
      </div>
      <div className="shrink-0 border-t border-line-control p-2">
        <Button variant="secondary" size="sm" className="w-full" onClick={() => onOpenIssues()}>
          {t('See list and board')}
        </Button>
      </div>
      {starting && (
        <StartDialog
          at={at}
          faces={data.bots}
          issue={starting}
          onClose={() => setStarting(undefined)}
          onStarted={(sessionId) => {
            setStarting(undefined)
            onOpenTask(sessionId)
          }}
        />
      )}
    </>
  )
}
