import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import { SearchBox } from '../../components/toolbar-search'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { botPresence } from './bot-presence'
import { statusLabel, tabLabel } from './labels'
import { hasUsageHold, reviewerStatus } from './request-status'
import { useBergaEnabled } from './queries'
import { requestActivity } from './request-activity'
import { GROUP_ORDER, TOWER_TABS, stepProgress, towerStatusOf } from './tower-model'
import { TowerLoadMore, TowerNotice, TowerUnavailable } from './TowerChrome'
import { RequestDetail } from './TowerDetail'
import { TowerFeedRow } from './TowerFeedRow'
import { ProposalCard, TowerOverview } from './TowerOverview'
import { useTower } from './useTower'

import type { TowerStatus } from './contract'
import type { OpenAdjustmentDraft } from './useStepAdjustment'
import type { FeedRow } from './TowerFeedRow'

export type TowerFeedProps = {
  teamId: string
  userId: string
  /** Wide, over the whole chat: the notices and settings show beside the list. */
  expanded: boolean
  onOpenConversation: (sessionId: string) => void
  onOpenInbox: () => void
  onOpenAdjustment?: OpenAdjustmentDraft
}

/** How many rows a group shows before "Show more". */
export const FEED_GROUP_LIMIT = 5

/** The Control tower as one compact list: what needs the person first, then all other work. */
export function TowerFeed(props: TowerFeedProps) {
  const enabled = useBergaEnabled(props.teamId)

  if (!enabled) return <TowerUnavailable />

  return <Feed key={`${props.teamId}:${props.userId}`} {...props} />
}

function Feed({
  teamId,
  userId,
  expanded,
  onOpenConversation,
  onOpenInbox,
  onOpenAdjustment,
}: TowerFeedProps) {
  const state = useTower(teamId, userId, onOpenInbox)
  const [folded, setFolded] = useState<ReadonlySet<TowerStatus>>(new Set())
  const [more, setMore] = useState<ReadonlySet<TowerStatus>>(new Set())
  const [extras, setExtras] = useState(false)
  const [inspecting, setInspecting] = useState<string>()
  const { tower, page, filter } = state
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

  const request = page.requests.find(({ id }) => id === inspecting)

  if (request)
    return (
      <div className="min-h-0 min-w-0 flex-1 overflow-auto px-4 py-3">
        <RequestDetail
          key={request.id}
          request={request}
          teamId={teamId}
          userId={userId}
          botName={(botId) => state.names.get(botId)}
          onOpenSession={onOpenConversation}
          onOpenAdjustment={onOpenAdjustment}
          onClose={() => setInspecting(undefined)}
          refresh={refresh}
        />
      </div>
    )

  const rows: FeedRow[] = [
    ...state.groups.flatMap((group) =>
      group.rows.map((row) => ({
        key: row.sessionId,
        status: row.live,
        title: row.title,
        who: row.botName,
        model: row.model,
        updatedAt: row.updatedAt,
        requester: row.requester,
        project: row.project?.name,
        prs: row.prs,
        onOpen: () => onOpenConversation(row.sessionId),
        onAnswer: row.live === 'attention' ? () => state.answerInInbox(row) : undefined,
      })),
    ),
    ...state.requests.map((request) => ({
      key: `request:${request.id}`,
      status: towerStatusOf(request.status),
      title: request.title,
      activity: requestActivity(request),
      note: hasUsageHold(request)
        ? t('Usage limit reached')
        : (reviewerStatus(request) ?? t('{done} of {total} steps', stepProgress(request))),
      updatedAt: request.createdAt,
      onOpen: () => onOpenConversation(request.originSessionId),
      ...(onOpenAdjustment && request.canInspectAdjustments
        ? { onInspect: () => setInspecting(request.id) }
        : {}),
    })),
  ]
  const proposals = filter.tab === 'all' || filter.tab === 'needs' ? page.proposals : []
  const groups = GROUP_ORDER.map((status) => ({
    status,
    rows: rows
      .filter((row) => row.status === status)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    proposals: status === 'attention' ? proposals : [],
  })).filter((group) => group.rows.length + group.proposals.length > 0)
  const toggle = (set: ReadonlySet<TowerStatus>, status: TowerStatus) => {
    const next = new Set(set)

    if (!next.delete(status)) next.add(status)

    return next
  }
  const overview = (
    <TowerOverview
      teamId={teamId}
      userId={userId}
      autonomy={page.autonomy}
      bots={page.bots}
      proposals={[]}
      refresh={refresh}
      onOpenSession={onOpenConversation}
      onOpenDraft={onOpenAdjustment}
      onShowWork={(botId) => state.change({ botId, tab: 'all' })}
    />
  )

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-shrink-0 flex-wrap items-center gap-1 px-3 pt-2.5">
          {TOWER_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              aria-pressed={filter.tab === tab}
              onClick={() => state.change({ tab })}
              className="flex h-6 items-center gap-1 rounded-full border border-line-subtle px-2 text-[12px] text-secondary hover:bg-state-hover aria-pressed:border-transparent aria-pressed:bg-state-selected aria-pressed:text-main"
            >
              {tabLabel(tab)}
              <span className="tabular-nums text-tertiary">{state.counts[tab]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-shrink-0 items-center gap-2 px-3 py-2">
          <div className="min-w-0 flex-1">
            <SearchBox
              fill
              label={t('Search work')}
              filter={filter.query}
              onFilterChange={(query) => state.change({ query })}
            />
          </div>
          {!expanded && (
            <Button
              size="sm"
              variant="secondary"
              aria-pressed={extras}
              title={t('Notices, Specialists and settings')}
              onClick={() => setExtras(!extras)}
            >
              <SlidersHorizontal aria-hidden className="size-3.5" />
            </Button>
          )}
        </div>
        {page.bots.length > 0 && (
          <ul aria-label={t('Bots')} className="flex flex-shrink-0 flex-wrap gap-1 px-3 pb-2">
            {page.bots.map((bot) => {
              const presence = botPresence(bot)

              return (
                <li key={bot.botId}>
                  <button
                    type="button"
                    onClick={() =>
                      state.change({ botId: filter.botId === bot.botId ? '' : bot.botId })
                    }
                    aria-pressed={filter.botId === bot.botId}
                    className="flex h-6 items-center gap-1.5 rounded-full bg-surface-muted px-2 text-[11px] text-secondary hover:text-main aria-pressed:bg-state-selected aria-pressed:text-main"
                  >
                    <StatusDot tone={presence.tone} label={presence.label} />
                    {bot.name}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-4">
          {extras && !expanded && <div className="px-1.5 pb-4">{overview}</div>}
          {!groups.length && (
            <TowerNotice>
              {t('Nothing here yet. Work you start with Berga, Bots and tasks shows up here.')}
            </TowerNotice>
          )}
          {groups.map((group) => {
            const open = !folded.has(group.status)
            const all = more.has(group.status)
            const shown = all ? group.rows : group.rows.slice(0, FEED_GROUP_LIMIT)
            const hidden = group.rows.length - shown.length

            return (
              <section key={group.status} data-feed-group={group.status} className="pt-1">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setFolded(toggle(folded, group.status))}
                  className="flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-[12px] font-medium text-secondary hover:bg-state-hover"
                >
                  {open ? (
                    <ChevronDown aria-hidden className="size-3.5" />
                  ) : (
                    <ChevronRight aria-hidden className="size-3.5" />
                  )}
                  {statusLabel(group.status)}
                  <span className="tabular-nums text-tertiary">
                    {group.rows.length + group.proposals.length}
                  </span>
                </button>
                {open && (
                  <ul className="flex flex-col">
                    {group.proposals.map((proposal) => (
                      <ProposalCard
                        key={proposal.id}
                        proposal={proposal}
                        teamId={teamId}
                        refresh={refresh}
                        onOpenSession={onOpenConversation}
                      />
                    ))}
                    {shown.map((row) => (
                      <TowerFeedRow key={row.key} row={row} />
                    ))}
                  </ul>
                )}
                {open && (hidden > 0 || all) && group.rows.length > FEED_GROUP_LIMIT && (
                  <button
                    type="button"
                    onClick={() => setMore(toggle(more, group.status))}
                    className="ml-9 h-6 text-[12px] text-tertiary hover:text-main"
                  >
                    {all ? t('Show less') : t('Show {n} more', { n: hidden })}
                  </button>
                )}
              </section>
            )
          })}
          <TowerLoadMore tower={tower} />
        </div>
      </div>
      {expanded && (
        <aside className="w-[22rem] flex-shrink-0 overflow-y-auto border-l border-line-subtle p-4">
          {overview}
        </aside>
      )}
    </div>
  )
}
