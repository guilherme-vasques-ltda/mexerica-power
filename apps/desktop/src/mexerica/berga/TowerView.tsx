import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { TowerControl } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { autopilotProposalsQuery, useBergaAutopilotEnabled, useBergaEnabled } from './queries'
import { useBergaShell, useOpenBergaChat } from './shell'
import { EMPTY_FILTER, requestPaused, towerStatusOf } from './tower-model'
import { TowerBanners, TowerHeader, TowerNotice } from './TowerChrome'
import { TowerDrawer } from './TowerDrawer'
import { TowerFilters } from './TowerFilters'
import { TowerList } from './TowerList'
import { TowerNeedsYou } from './TowerNeedsYou'
import { SpecialistsStrip } from './TowerOverview'
import { useBrief } from './useBrief'
import { useTower } from './useTower'

import type { TowerPage } from './contract'
import type { TowerRow } from './tower-model'
import type { SidePanel } from './TowerDrawer'
import type { Selection } from './TowerList'

export type TowerViewProps = {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
  onOpenInbox: () => void
}

type TowerState = ReturnType<typeof useTower>

/** The Control tower: action-first view of everything waiting on you, your team, and all work. */
export function TowerView(props: TowerViewProps) {
  const enabled = useBergaEnabled(props.teamId)

  if (!enabled)
    return (
      <TowerNotice>
        <TowerControl aria-hidden className="size-6 text-tertiary" />
        {t('The Control tower is not available on this server.')}
      </TowerNotice>
    )

  return <Tower key={`${props.teamId}:${props.userId}`} {...props} />
}

function WorkSection({
  state,
  page,
  selected,
  onSelect,
  onOpenSession,
}: {
  state: TowerState
  page: TowerPage
  selected: Selection
  onSelect: (selection: Selection) => void
  onOpenSession: (sessionId: string) => void
}) {
  const { tower, rows, groups, requests, names, setFilter } = state
  const nothing = !rows.length && !page.requests.length

  return (
    <section aria-label={t('Work')} className="flex flex-col gap-2.5">
      <h2 className="text-[12px] font-semibold uppercase tracking-wide text-secondary">
        {t('Work')}
      </h2>
      <div className="overflow-hidden rounded-2xl border border-line-control/70 bg-surface-raised/60">
        <TowerFilters
          filter={state.filter}
          counts={state.counts}
          names={state.names}
          change={state.change}
          setFilter={state.setFilter}
        />
        {nothing && (
          <TowerNotice>
            {t('Nothing here yet. Work you start with Berga, Bots and tasks shows up here.')}
          </TowerNotice>
        )}
        {!nothing && !groups.length && !requests.length && (
          <TowerNotice>
            {t('No work matches these filters.')}
            <Button size="sm" variant="secondary" onClick={() => setFilter(EMPTY_FILTER)}>
              {t('Clear filters')}
            </Button>
          </TowerNotice>
        )}
        <TowerList
          requests={requests}
          groups={groups}
          selected={selected}
          botName={(botId) => names.get(botId)}
          onSelect={onSelect}
          onOpenSession={onOpenSession}
        />
        {tower.hasNextPage && (
          <div className="flex justify-center border-t border-line-control/50 py-3">
            <Button
              size="sm"
              variant="secondary"
              disabled={tower.isFetchingNextPage}
              onClick={() => void tower.fetchNextPage()}
            >
              {t('Load more')}
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}

function resolveAttention(
  page: TowerPage,
  rows: readonly TowerRow[],
  briefCount: number,
  autopilotCount: number,
) {
  const needsRows = rows.filter((row) => row.live === 'attention' || row.live === 'ready')
  const needsRequests = page.requests.filter((entry) => {
    if (requestPaused(entry)) return false
    const state = towerStatusOf(entry.status)

    return state === 'attention' || state === 'ready'
  })
  const rules = page.autonomy?.rules ?? []
  const suggestedCount = rules.filter((rule) => rule.status === 'suggested').length
  const activeRulesCount = rules.filter((rule) => rule.status === 'active').length
  const totalNeeds =
    needsRows.length +
    needsRequests.length +
    page.proposals.length +
    briefCount +
    suggestedCount +
    autopilotCount

  return { needsRows, needsRequests, activeRulesCount, totalNeeds }
}

function panelSelections(panel: SidePanel) {
  return {
    settingsOpen: panel?.kind === 'settings',
    selectedWork: panel?.kind === 'item' || panel?.kind === 'request' ? (panel as Selection) : null,
    selectedBotId: panel?.kind === 'bot' ? panel.botId : undefined,
  }
}

function Tower({ teamId, userId, onOpenConversation, onOpenInbox }: TowerViewProps) {
  const state = useTower(teamId, userId, onOpenInbox)
  const shell = useBergaShell(teamId, userId)
  const chat = useOpenBergaChat(teamId, userId, onOpenConversation)
  const { brief, write: briefWrite } = useBrief({ teamId, userId }, true)
  const autopilotEnabled = useBergaAutopilotEnabled(teamId)
  const autopilot = useQuery(
    { ...autopilotProposalsQuery(teamId, userId), enabled: autopilotEnabled },
    queryClient,
  )
  const [panel, setPanel] = useState<SidePanel>(null)
  const { tower, page, rows } = state
  const refresh = () => tower.refetch()
  const openChat = () => void chat.open()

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

  const briefCount = brief.data?.items.length ?? 0
  const autopilotCount = autopilotEnabled ? (autopilot.data?.length ?? 0) : 0
  const attention = resolveAttention(page, rows, briefCount, autopilotCount)
  const { settingsOpen, selectedWork, selectedBotId } = panelSelections(panel)
  const settingsHighlight =
    (brief.data?.preferences.focus ?? false) || attention.activeRulesCount > 0

  return (
    <div className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet text-main">
      <TowerHeader
        needsCount={attention.totalNeeds}
        activeCount={state.counts.active}
        blockedCount={state.counts.blocked}
        asOf={page.asOf}
        fetching={tower.isFetching}
        chatPending={chat.pending}
        settingsOpen={settingsOpen}
        settingsHighlight={settingsHighlight}
        onRefresh={() => void refresh()}
        onToggleSettings={() => setPanel(settingsOpen ? null : { kind: 'settings' })}
        onChat={openChat}
      />
      <div className="flex min-h-0 flex-1 flex-col @[56rem]:flex-row">
        <div
          className={clsx(
            'min-h-0 min-w-0 flex-1 overflow-y-auto',
            panel !== null && 'hidden @[56rem]:block',
          )}
        >
          <div className="mx-auto flex w-full max-w-[1060px] flex-col gap-6 px-4 py-5 @[40rem]:px-7">
            <TowerBanners
              needsComputer={shell.needsComputer}
              openComputers={shell.openComputers}
              stale={tower.isError}
              asOf={page.asOf}
              onRetry={() => void refresh()}
            />
            <TowerNeedsYou
              teamId={teamId}
              userId={userId}
              autonomy={page.autonomy}
              proposals={page.proposals}
              briefData={brief.data}
              briefWrite={{ pending: briefWrite.isPending, mutate: briefWrite.mutate }}
              needsRows={attention.needsRows}
              needsRequests={attention.needsRequests}
              autopilotCount={autopilotCount}
              settingsOpen={settingsOpen}
              botName={(botId) => state.names.get(botId)}
              refresh={refresh}
              onSelect={setPanel}
              onAnswerInInbox={state.answerInInbox}
              onOpenSession={onOpenConversation}
            />
            <SpecialistsStrip
              bots={page.bots}
              selectedBotId={selectedBotId}
              activeBotId={state.filter.botId}
              onSelectBot={(botId) =>
                setPanel(selectedBotId === botId ? null : { kind: 'bot', botId })
              }
            />
            <WorkSection
              state={state}
              page={page}
              selected={selectedWork}
              onSelect={setPanel}
              onOpenSession={onOpenConversation}
            />
          </div>
        </div>
        {panel && (
          <TowerDrawer
            panel={panel}
            page={page}
            state={state}
            teamId={teamId}
            userId={userId}
            refresh={refresh}
            onOpenSession={onOpenConversation}
            onAskBerga={openChat}
            onClose={() => setPanel(null)}
          />
        )}
      </div>
    </div>
  )
}
