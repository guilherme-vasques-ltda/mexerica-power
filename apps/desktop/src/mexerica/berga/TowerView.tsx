import clsx from 'clsx'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { PanelErrorBoundary } from '../error-recovery/PanelErrorBoundary'

import { UrgentNotices } from './BriefPanel'
import { CouncilInvitation } from './council/CouncilInvitation'
import { CouncilTowerDetail, CouncilTowerList } from './council/CouncilTower'
import { useCouncilAvailable } from './council/queries'
import { HistoryEntryButton } from './history/HistoryEntryButton'
import { useBergaEnabled } from './queries'
import { useBergaShell, useOpenBergaChat } from './shell'
import { EMPTY_FILTER } from './tower-model'
import {
  TowerBanners,
  TowerFilters,
  TowerHeader,
  TowerLoadMore,
  TowerNotice,
  TowerUnavailable,
} from './TowerChrome'
import { ItemDetail, RequestDetail } from './TowerDetail'
import { TowerList } from './TowerList'
import { TowerOverview } from './TowerOverview'
import { useTower } from './useTower'

import type { TowerPage } from './contract'
import type { OpenAdjustmentDraft } from './useStepAdjustment'
import type { Selection } from './TowerList'
import type { ReactNode } from 'react'

export type TowerViewProps = {
  teamId: string
  userId: string
  onOpenConversation: (sessionId: string) => void
  onOpenInbox: () => void
  onOpenAdjustment?: OpenAdjustmentDraft
}

type TowerState = ReturnType<typeof useTower>

/** The Control tower: every piece of work the person may see, whoever started it. */
export function TowerView(props: TowerViewProps) {
  const enabled = useBergaEnabled(props.teamId)

  if (!enabled) return <TowerUnavailable />

  return <Tower key={`${props.teamId}:${props.userId}`} {...props} />
}

function WorkList({
  state,
  page,
  selected,
  onSelect,
  onOpenSession,
  compact,
  council,
}: {
  state: TowerState
  page: TowerPage
  selected: Selection
  onSelect: (selection: Selection) => void
  onOpenSession: (sessionId: string) => void
  compact: boolean
  council?: ReactNode
}) {
  const { tower, rows, groups, requests, names, setFilter } = state
  const nothing = !rows.length && !page.requests.length

  return (
    <div
      className={clsx(
        'min-h-0 flex-1 overflow-y-auto pb-4',
        compact ? 'px-2' : 'px-2 @[40rem]:px-3',
      )}
    >
      {council}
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
        compact={compact}
      />
      <TowerLoadMore tower={tower} />
    </div>
  )
}

function Tower({
  teamId,
  userId,
  onOpenConversation,
  onOpenInbox,
  onOpenAdjustment,
}: TowerViewProps) {
  const scope = { teamId, userId }
  const councilAvailable = useCouncilAvailable(scope)
  const state = useTower(teamId, userId, onOpenInbox)
  const shell = useBergaShell(teamId, userId)
  const chat = useOpenBergaChat(teamId, userId, onOpenConversation)
  const [selected, setSelected] = useState<Selection>(null)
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

  const item =
    selected?.kind === 'item' ? rows.find((row) => row.sessionId === selected.id) : undefined
  const request =
    selected?.kind === 'request'
      ? page.requests.find((entry) => entry.id === selected.id)
      : undefined
  const council = councilAvailable && selected?.kind === 'council' ? selected.id : undefined
  const invitation =
    councilAvailable && !tower.isError && item ? state.councilQuestion(item) : undefined
  const openCouncil = (id: string) => setSelected({ kind: 'council', id })
  const open = Boolean(item ?? request ?? council)
  const common = {
    botName: (botId: string) => state.names.get(botId),
    onClose: () => setSelected(null),
    onOpenSession: onOpenConversation,
    onAskBerga: openChat,
  }

  return (
    <div className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet text-main">
      <TowerHeader
        counts={state.counts}
        asOf={page.asOf}
        fetching={tower.isFetching}
        chatPending={chat.pending}
        chatVariant={open ? 'secondary' : 'primary'}
        onRefresh={() => void refresh()}
        onChat={openChat}
        history={
          <HistoryEntryButton teamId={teamId} size="sm" onOpenSession={onOpenConversation} />
        }
      />
      <UrgentNotices teamId={teamId} userId={userId} onOpenSession={onOpenConversation} />
      <TowerBanners
        needsComputer={shell.needsComputer}
        openComputers={shell.openComputers}
        stale={tower.isError}
        asOf={page.asOf}
        onRetry={() => void refresh()}
      />
      <div className="flex min-h-0 flex-1 flex-col @[56rem]:flex-row">
        <section
          aria-label={t('Work')}
          data-tower-work=""
          className={clsx(
            'flex min-h-0 min-w-0 flex-col',
            open
              ? 'hidden @[56rem]:flex @[56rem]:w-72 @[56rem]:shrink-0 @[56rem]:bg-surface-panel'
              : 'flex-1',
          )}
        >
          <TowerFilters
            filter={state.filter}
            counts={state.counts}
            names={state.names}
            change={state.change}
            setFilter={state.setFilter}
            compact={open}
          />
          <WorkList
            state={state}
            page={page}
            selected={selected}
            onSelect={setSelected}
            onOpenSession={onOpenConversation}
            compact={open}
            council={
              councilAvailable && (
                <CouncilTowerList scope={scope} selected={council} onOpen={openCouncil} />
              )
            }
          />
        </section>
        {open ? (
          <section
            aria-label={t('Details')}
            data-tower-detail=""
            className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface-sheet"
          >
            <div
              data-tower-detail-content=""
              className="mx-auto w-full max-w-[54rem] p-4 @[56rem]:p-8"
            >
              <PanelErrorBoundary
                panel="tower-detail"
                variant="compact"
                resetKey={`${teamId}:${selected?.kind ?? 'overview'}:${selected?.id ?? ''}`}
                onReset={() => setSelected(null)}
              >
                {item && (
                  <ItemDetail
                    row={item}
                    onOpenInbox={() => state.answerInInbox(item)}
                    council={
                      invitation?.revision !== undefined && (
                        <CouncilInvitation
                          key={JSON.stringify([item.sessionId, invitation.id, invitation.revision])}
                          scope={scope}
                          sessionId={item.sessionId}
                          questionId={invitation.id}
                          revision={invitation.revision}
                          onOpen={openCouncil}
                          onOpenSession={onOpenConversation}
                        />
                      )
                    }
                    {...common}
                  />
                )}
                {council && (
                  <CouncilTowerDetail
                    key={council}
                    scope={scope}
                    id={council}
                    onClose={common.onClose}
                    onOpenSession={onOpenConversation}
                  />
                )}
                {request && (
                  <RequestDetail
                    key={request.id}
                    request={request}
                    teamId={teamId}
                    userId={userId}
                    onOpenAdjustment={onOpenAdjustment}
                    refresh={refresh}
                    {...common}
                  />
                )}
              </PanelErrorBoundary>
            </div>
          </section>
        ) : (
          <aside
            aria-label={t('Overview')}
            data-tower-overview=""
            className="min-h-0 overflow-y-auto border-t border-line-control/60 p-4 @[56rem]:w-[360px] @[56rem]:shrink-0 @[56rem]:border-l @[56rem]:border-t-0 @[56rem]:p-5"
          >
            <PanelErrorBoundary panel="tower-detail" variant="compact" resetKey={teamId}>
              <TowerOverview
                teamId={teamId}
                userId={userId}
                autonomy={page.autonomy}
                bots={page.bots}
                proposals={page.proposals}
                refresh={refresh}
                onOpenSession={onOpenConversation}
                onOpenDraft={onOpenAdjustment}
                onShowWork={(botId) => state.change({ botId, tab: 'all' })}
              />
            </PanelErrorBoundary>
          </aside>
        )}
      </div>
    </div>
  )
}
