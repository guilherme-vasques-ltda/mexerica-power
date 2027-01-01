import { useState } from 'react'

import { t } from '../../../i18n'
import { setSubAgentsFilter, useSubAgentsFilter } from '../../../lib/chatSummaryPanel'
import { readWorkTreeView, writeWorkTreeView } from '../../../mexerica/work-tree/memory'
import { above } from '../../../mexerica/work-tree/folds'
import { visibleRows } from '../../../mexerica/work-tree/tree'
import { useWorkTreeActions } from '../../../mexerica/work-tree/useWorkTreeActions'
import { WorkTree } from '../../../mexerica/work-tree/WorkTree'

import { shownSubAgentsFilter, subAgentsFilterOptions } from './chatSummaryModel'
import { SummarySection, focusRingClass } from './ChatSummaryRows'
import { FilterPills } from './SummaryFilterPills'

import type { WorkTreeScope, WorkTreeView } from '../../../mexerica/work-tree/memory'
import type { WorkNode } from '../../../mexerica/work-tree/tree'
import type { Listing } from '../../../mexerica/work-tree/useTeamChats'

/** Everything this work started, at any depth, with an Active and Done filter. */
export function SubAgentsSection({
  subAgents,
  teamId,
  onOpen,
  listing = 'ready',
  onRetry,
  scope,
}: {
  subAgents: WorkNode[]
  teamId: string
  onOpen: (sessionId: string) => void
  listing?: Listing
  onRetry?: () => void
  scope?: WorkTreeScope
}) {
  const stored = useSubAgentsFilter()
  // The filter in force when this work was first seen stays with it.
  const [view, setView] = useState(() => {
    const saved = readWorkTreeView(scope)
    const next = { ...saved, filter: saved.filter ?? stored }

    writeWorkTreeView(scope, next)

    return next
  })
  const options = subAgentsFilterOptions(subAgents)
  const filter = shownSubAgentsFilter(view.filter, options)

  const change = (patch: Partial<WorkTreeView>) => {
    const next = { ...view, ...patch }

    writeWorkTreeView(scope, next)
    setView(next)
  }
  const actions = useWorkTreeActions({
    teamId,
    nodes: subAgents,
    onOpen,
    onActed: (sessionId) => {
      const collapsed = new Set(view.collapsed)

      for (const id of above(subAgents, sessionId)) collapsed.delete(id)
      change({ collapsed })
    },
  })

  return (
    <SummarySection
      title={t('Sub-tasks')}
      header={
        options.length > 0 && (
          <FilterPills
            label={t('Filter sub-tasks by status')}
            options={options}
            selected={filter}
            onSelect={(next) => {
              setSubAgentsFilter(next)
              change({ filter: next, extra: 0, scrollTop: 0 })
            }}
          />
        )
      }
    >
      {(listing === 'loading' || listing === 'partial') && (
        <p role="status" className="text-[12px] text-tertiary">
          {t('Still loading helper jobs…')}
        </p>
      )}
      {listing === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[12px] text-tertiary">
          <span>{t('Couldn’t load helper jobs.')}</span>
          <button
            type="button"
            onClick={onRetry}
            className={`rounded-md px-1.5 py-0.5 text-secondary underline ${focusRingClass}`}
          >
            {t('Try again')}
          </button>
        </div>
      )}
      <WorkTree
        rows={visibleRows(subAgents, filter, view.collapsed)}
        actions={actions}
        view={view}
        settled={listing === 'ready'}
        onChange={change}
        onOpen={onOpen}
      />
    </SummarySection>
  )
}
