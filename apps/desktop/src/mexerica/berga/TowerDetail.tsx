import { MessageSquare } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { deliveryLabel, requestMeta, requestRowLabel, shortTime, statusLabel } from './labels'
import { RequestStepRow } from './RequestStepRow'
import { RequestWork } from './RequestWork'
import { PauseStatus, RequestActions } from './RequestActions'
import { useStepAdjustment } from './useStepAdjustment'
import { requestDisplayStatus } from './tower-model'
import { DetailHeader } from './TowerDetailHeader'

import type { OpenAdjustmentDraft } from './useStepAdjustment'
import type { BergaRequest } from './contract'
import type { TowerRow } from './tower-model'
import type { ComponentProps, ReactNode } from 'react'

type Common = {
  botName: (botId: string) => string | undefined
  onClose: () => void
  onOpenSession: (sessionId: string) => void
  onAskBerga: () => void
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2 py-1 text-[12.5px]">
      <dt className="text-secondary">{term}</dt>
      <dd className="min-w-0 break-words text-primary">{children}</dd>
    </div>
  )
}

function ReportCard({ row }: { row: TowerRow }) {
  return (
    <section
      aria-label={t('Latest report')}
      className="rounded-lg border border-line-control/70 bg-surface-raised p-3"
    >
      <h3 className="text-[12px] font-semibold text-secondary">
        {t('Latest report')}
        {row.reportedAt && (
          <span className="font-normal text-tertiary"> · {shortTime(row.reportedAt)}</span>
        )}
      </h3>
      <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-primary">
        {row.summary}
      </p>
    </section>
  )
}

function ItemActions({
  row,
  onOpenInbox,
  onOpenSession,
  onAskBerga,
}: Pick<Common, 'onOpenSession' | 'onAskBerga'> & { row: TowerRow; onOpenInbox: () => void }) {
  const needsYou = row.live === 'attention' && row.inbox
  const parent = row.parentSessionId

  return (
    <>
      {needsYou && (
        <Button size="sm" onClick={onOpenInbox}>
          {t('Answer in Inbox')}
        </Button>
      )}
      <Button
        size="sm"
        variant={needsYou ? 'secondary' : 'primary'}
        onClick={() => onOpenSession(row.sessionId)}
      >
        {t('Open work session')}
      </Button>
      {parent && (
        <Button size="sm" variant="secondary" onClick={() => onOpenSession(parent)}>
          {t('Open origin conversation')}
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onAskBerga}>
        <MessageSquare aria-hidden className="size-3.5" />
        {t('Ask Berga')}
      </Button>
    </>
  )
}

const originLabel = (row: TowerRow) => (row.source === 'bot' ? t('Bot conversation') : t('Task'))

function ItemFacts({ row, executor }: { row: TowerRow; executor?: string }) {
  const computer = [row.runtime, row.provider].filter(Boolean).join(' · ')

  return (
    <section aria-labelledby="berga-detail-facts">
      <h3 id="berga-detail-facts" className="text-[13px] font-semibold text-primary">
        {t('Details')}
      </h3>
      <dl className="mt-1">
        <Fact term={t('Status')}>{statusLabel(row.live)}</Fact>
        {executor && <Fact term={t('Executor')}>{executor}</Fact>}
        <Fact term={t('Origin')}>{originLabel(row)}</Fact>
        {computer && <Fact term={t('Computer')}>{computer}</Fact>}
        {row.model && <Fact term={t('Model')}>{row.model}</Fact>}
        {row.reportDelivery && <Fact term={t('Report')}>{deliveryLabel(row.reportDelivery)}</Fact>}
        {row.updatedAt && <Fact term={t('Updated')}>{shortTime(row.updatedAt)}</Fact>}
        {!row.owned && <Fact term={t('Access')}>{t('Shared with you')}</Fact>}
      </dl>
    </section>
  )
}

export function ItemDetail({
  row,
  onOpenInbox,
  ...common
}: Common & { row: TowerRow; onOpenInbox: () => void }) {
  const executor = row.botName ?? (row.botId ? common.botName(row.botId) : undefined)

  return (
    <article aria-labelledby="berga-detail-title" className="flex flex-col gap-6">
      <DetailHeader
        status={row.live}
        label={statusLabel(row.live)}
        title={row.title || t('Untitled')}
        meta={[executor, originLabel(row)].filter(Boolean).join(' · ')}
        actions={
          <ItemActions
            row={row}
            onOpenInbox={onOpenInbox}
            onOpenSession={common.onOpenSession}
            action={
              adjustment.canOpen(step) && (
                <Button
                  className="mt-2"
                  variant="secondary"
                  size="sm"
                  disabled={adjustment.pending}
                  onClick={() => adjustment.open(step)}
                >
                  {t('Request adjustment')}
                </Button>
              )
            }
            onAskBerga={common.onAskBerga}
          />
        }
        onClose={common.onClose}
      />
      {row.summary && <ReportCard row={row} />}
      <ItemFacts row={row} executor={executor} />
    </article>
  )
}

export function RequestDetail({
  request,
  teamId,
  userId,
  refresh,
  onOpenAdjustment,
  ...common
}: Omit<Common, 'onAskBerga'> & {
  request: BergaRequest
  teamId: string
  userId: string
  refresh: () => Promise<unknown>
  onAskBerga?: Common['onAskBerga']
  onOpenAdjustment?: OpenAdjustmentDraft
}) {
  const adjustment = useStepAdjustment(teamId, userId, request, onOpenAdjustment)
  const identity = JSON.stringify([teamId, userId, request.id])

  return (
    <article aria-labelledby="berga-detail-title" className="flex flex-col gap-6">
      <DetailHeader
        status={requestDisplayStatus(request)}
        label={requestRowLabel(request)}
        title={request.title || t('Untitled')}
        meta={requestMeta(request)}
        actions={
          <>
            {request.originSessionId && (
              <Button size="sm" onClick={() => common.onOpenSession(request.originSessionId)}>
                {t('Open origin conversation')}
              </Button>
            )}
            {common.onAskBerga && (
              <Button size="sm" variant="ghost" onClick={common.onAskBerga}>
                <MessageSquare aria-hidden className="size-3.5" />
                {t('Ask Berga')}
              </Button>
            )}
            <RequestActions
              key={`${teamId}:${request.id}:${String(request.pause?.revision)}`}
              teamId={teamId}
              request={request}
              refresh={refresh}
            />
          </>
        }
        onClose={common.onClose}
      />
      <PauseStatus request={request} />
      {adjustment.failed && (
        <Button size="sm" variant="ghost" onClick={adjustment.retry}>
          {t('Retry')}
        </Button>
      )}
      <RequestWork
        key={identity}
        request={request}
        identity={identity}
        focusEnabled={request.focusPending === true}
        renderStep={({ step, index }, focusable, onFocusDependency) => (
          <RequestStepRow
            key={index}
            {...{ step, index, focusable, onFocusDependency }}
            steps={request.steps}
            botName={common.botName}
            onOpenSession={common.onOpenSession}
            action={
              adjustment.canOpen(step) && (
                <Button
                  className="mt-2"
                  variant="secondary"
                  size="sm"
                  disabled={adjustment.pending}
                  onClick={() => adjustment.open(step)}
                >
                  {t('Request adjustment')}
                </Button>
              )
            }
          />
        )}
      />
    </article>
  )
}

export function FeedRequestDetail(props: ComponentProps<typeof RequestDetail>) {
  return (
    <div
      data-berga-detail-scroll=""
      className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        props.onClose()
      }}
    >
      <RequestDetail {...props} />
    </div>
  )
}
