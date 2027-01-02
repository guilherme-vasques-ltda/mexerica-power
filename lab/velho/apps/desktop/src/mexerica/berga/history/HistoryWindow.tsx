// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useActAlone } from '../../act-alone/queries'
import { BERGA_NAME } from '../name'

import { HISTORY_PERIODS, kindLabel, periodLabel, periodStart } from './history-labels'
import { historyQuery } from './history-queries'
import { HISTORY_BERGA, HISTORY_KINDS } from './history-types'
import { HistoryList } from './HistoryList'

import type { HistoryPeriod } from './history-labels'
import type { HistoryKind, HistoryPage } from './history-types'

type Props = { teamId: string; userId: string; onOpenSession: (sessionId: string) => void }
type Choice = { period: HistoryPeriod; since: string; bot: string; kind: '' | HistoryKind }

const start = (): Choice => ({ period: '7', since: periodStart('7'), bot: '', kind: '' })

function HistoryFilters({
  teamId,
  choice,
  bots,
  onChange,
}: {
  teamId: string
  choice: Choice
  bots: HistoryPage['bots']
  onChange: (change: Partial<Choice>) => void
}) {
  // An older server refuses the filter it does not know.
  const changes = useActAlone(teamId)
  const kinds = HISTORY_KINDS.filter((kind) => changes || kind !== 'change')

  return (
    <div className="flex flex-wrap items-center gap-2">
      <AppSelect
        size="sm"
        ariaLabel={t('Period|history')}
        value={choice.period}
        onValueChange={(value) => {
          const period = value as HistoryPeriod

          onChange({ period, since: periodStart(period) })
        }}
        options={HISTORY_PERIODS.map((value) => ({ value, label: periodLabel(value) }))}
      />
      <AppSelect
        size="sm"
        ariaLabel={t('Bot')}
        value={choice.bot}
        onValueChange={(bot) => onChange({ bot })}
        options={[
          { value: '', label: t('Berga and every Bot') },
          { value: HISTORY_BERGA, label: BERGA_NAME },
          ...bots.map((bot) => ({ value: bot.botId, label: bot.name || t('Untitled') })),
        ]}
      />
      <AppSelect
        size="sm"
        ariaLabel={t('Type')}
        value={choice.kind}
        onValueChange={(kind) => onChange({ kind: kind as Choice['kind'] })}
        options={[
          { value: '', label: t('Every action|history') },
          ...kinds.map((value) => ({ value, label: kindLabel(value) })),
        ]}
      />
    </div>
  )
}

function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div role="status" className="flex items-center gap-2 text-[12.5px] text-secondary">
      <span className="min-w-0 flex-1">{text}</span>
      <Button size="xs" variant="secondary" onClick={onRetry}>
        {t('Retry')}
      </Button>
    </div>
  )
}

function HistoryPages({
  teamId,
  pages,
  onRetry,
  onOpenSession,
}: {
  teamId: string
  pages: HistoryPage[]
  onRetry: () => void
  onOpenSession: (sessionId: string) => void
}) {
  const entries = pages.flatMap((page) => page.entries)
  const missing = HISTORY_KINDS.filter((kind) =>
    pages.some((page) => page.unavailable.includes(kind)),
  )
  const { reply, plugin, change } = pages[0]?.retentionDays ?? {}

  return (
    <>
      {missing.length > 0 && (
        <Failed
          text={t('Part of the history could not load: {parts}.', {
            parts: missing.map(kindLabel).join(', '),
          })}
          onRetry={onRetry}
        />
      )}
      {!entries.length && !missing.length && (
        <p role="status" className="py-6 text-center text-[12.5px] text-secondary">
          {t('Nothing was recorded with these filters.')}
        </p>
      )}
      <HistoryList teamId={teamId} entries={entries} onOpenSession={onOpenSession} />
      {reply && plugin && (
        <p className="text-xs text-tertiary">
          {t('Replies are kept for {reply} days and outside services for {plugin} days.', {
            reply,
            plugin,
          })}
          {change && ` ${t('Changes you can undo are kept for {days} days.', { days: change })}`}
        </p>
      )}
    </>
  )
}

/** What Berga and the Bots did in the person's name, with the undo of what can be undone. */
export function HistoryBody({ teamId, userId, onOpenSession }: Props) {
  const [choice, setChoice] = useState(start)
  const { since, bot, kind } = choice
  const history = useInfiniteQuery(
    historyQuery(teamId, userId, { since, ...(bot ? { bot } : {}), ...(kind ? { kind } : {}) }),
    queryClient,
  )
  const [bots, setBots] = useState<HistoryPage['bots']>([])
  const latest = history.data?.pages[0]?.bots

  // The names stay while another filter loads, so the choice never turns blank.
  if (latest && latest !== bots) setBots(latest)
  const retry = () => void history.refetch()

  return (
    <div className="flex flex-col gap-4 px-5 pb-5">
      <HistoryFilters
        teamId={teamId}
        choice={choice}
        bots={bots}
        onChange={(change) => setChoice((current) => ({ ...current, ...change }))}
      />
      {history.isPending && (
        <p role="status" className="text-[12.5px] text-secondary">
          {t('Loading…')}
        </p>
      )}
      {history.isError && <Failed text={t('Could not load the history')} onRetry={retry} />}
      {history.data && (
        <HistoryPages
          teamId={teamId}
          pages={history.data.pages}
          onRetry={retry}
          onOpenSession={onOpenSession}
        />
      )}
      {history.hasNextPage && (
        <div className="flex justify-center">
          <Button
            size="sm"
            variant="secondary"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            {t('Load more')}
          </Button>
        </div>
      )}
    </div>
  )
}

export function HistoryWindow({
  open,
  onClose,
  ...props
}: Props & { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('History')}
      description={t('What Berga and your Bots did in your name.')}
      width={760}
      fillHeight
    >
      {open && <HistoryBody {...props} />}
    </Modal>
  )
}
