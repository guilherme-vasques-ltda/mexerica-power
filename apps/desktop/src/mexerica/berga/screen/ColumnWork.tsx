import clsx from 'clsx'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ProposalCard } from '../ProposalCard'
import { TowerLoadMore, TowerNotice } from '../TowerChrome'
import { useTower } from '../useTower'

import { ColumnEntry } from './ColumnEntry'
import { SECTIONS, towerSections } from './sections'

import type { Section } from './sections'

const noInbox = () => {}

const sectionTitle: Record<Section, () => string> = {
  waiting: () => t('Waiting for you|column'),
  progress: () => t('In progress|column'),
  stopped: () => t('Stopped|section'),
  ready: () => t('Ready today'),
}

/** The column's list: what waits for the person, what moves, what stopped and what ended today. */
export function ColumnWork({
  teamId,
  userId,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const state = useTower(teamId, userId, noInbox)
  const { tower, page } = state
  const refresh = () => tower.refetch()

  if (tower.isPending)
    return (
      <TowerNotice>
        <span aria-busy>{t('Loading…')}</span>
      </TowerNotice>
    )
  if (!page)
    return (
      <TowerNotice>
        {t('Could not load the Control tower.')}
        <Button
          size="sm"
          variant="secondary"
          disabled={tower.isFetching}
          onClick={() => void refresh()}
        >
          {t('Retry')}
        </Button>
      </TowerNotice>
    )

  const sections = towerSections(state.rows, page.requests)
  const shown = SECTIONS.map((section) => ({
    section,
    entries: sections[section],
    proposals: section === 'waiting' ? page.proposals : [],
  })).filter(({ entries, proposals }) => entries.length + proposals.length > 0)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2">
      {!shown.length && (
        <p className="px-2.5 py-2 text-[13px] text-secondary">
          {t('What you ask Berga to do shows up here.')}
        </p>
      )}
      {shown.map(({ section, entries, proposals }) => (
        <section key={section} data-column-section={section} className="pb-3.5">
          <h3
            className={clsx(
              'px-2.5 pb-1.5 pt-1.5 text-[13px]',
              section === 'waiting' ? 'font-bold text-status-attention' : 'text-secondary',
            )}
          >
            {sectionTitle[section]()}
            <span className={clsx('ms-1.5 tabular-nums', section !== 'waiting' && 'text-tertiary')}>
              {entries.length + proposals.length}
            </span>
          </h3>
          <ul className="flex flex-col">
            {proposals.map((proposal) => (
              <ProposalCard
                key={proposal.id}
                proposal={proposal}
                teamId={teamId}
                refresh={refresh}
                onOpenSession={onOpenConversation}
              />
            ))}
            {entries.map((entry) => (
              <ColumnEntry
                key={entry.key}
                entry={entry}
                waiting={section === 'waiting'}
                finished={section === 'ready'}
                teamId={teamId}
                names={state.names}
                questionFor={state.questionFor}
                refresh={refresh}
                onOpenConversation={onOpenConversation}
              />
            ))}
          </ul>
        </section>
      ))}
      <TowerLoadMore tower={tower} />
    </div>
  )
}
