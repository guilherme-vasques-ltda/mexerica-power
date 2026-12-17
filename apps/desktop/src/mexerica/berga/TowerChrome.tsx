import clsx from 'clsx'
import { RefreshCw, SlidersHorizontal, TowerControl } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { shortTime } from './labels'

import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'

export function SourceStatus({ query, message }: { query?: UseQueryResult; message: string }) {
  if (!query || query.isSuccess) return null
  if (query.isPending) return <TowerNotice>{t('Loading…')}</TowerNotice>

  return (
    <TowerNotice>
      {message}
      <Button
        size="sm"
        variant="secondary"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        {t('Retry')}
      </Button>
    </TowerNotice>
  )
}

export function TowerNotice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex flex-1 items-center justify-center p-6 text-center">
      <div className="flex max-w-sm flex-col items-center gap-3 text-[13px] text-secondary">
        {children}
      </div>
    </div>
  )
}

function HeaderSummary({
  needsCount,
  activeCount,
  blockedCount,
}: {
  needsCount: number | null
  activeCount: number
  blockedCount: number
}) {
  const parts: ReactNode[] = []

  if (needsCount !== null && needsCount > 0) {
    parts.push(
      <span key="needs" className="font-semibold text-status-attention">
        {t('{n} need you', { n: needsCount })}
      </span>,
    )
  } else if (needsCount === 0 && blockedCount === 0) {
    parts.push(
      <span key="clear" className="font-medium text-status-success">
        {t('All clear')}
      </span>,
    )
  }
  parts.push(<span key="active">{t('{n} in progress', { n: activeCount })}</span>)
  if (blockedCount > 0) {
    parts.push(
      <span key="blocked" className="font-medium text-status-danger">
        {t('{n} blocked', { n: blockedCount })}
      </span>,
    )
  }

  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-secondary">
      {parts.map((part, index) => (
        <span key={index} className="inline-flex items-center gap-1.5">
          {index > 0 && <span aria-hidden>·</span>}
          {part}
        </span>
      ))}
    </p>
  )
}

type HeaderProps = {
  needsCount: number | null
  activeCount: number
  blockedCount: number
  asOf: string
  fetching: boolean
  chatPending: boolean
  settingsOpen: boolean
  settingsHighlight?: boolean
  onRefresh: () => void
  onToggleSettings: () => void
  onChat: () => void
}

export function TowerHeader({
  needsCount,
  activeCount,
  blockedCount,
  asOf,
  fetching,
  chatPending,
  settingsOpen,
  settingsHighlight,
  onRefresh,
  onToggleSettings,
  onChat,
}: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-control/60 px-4 py-3 @[40rem]:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-secondary">
          <TowerControl aria-hidden className="size-4" strokeWidth={1.85} />
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-[16px] font-semibold tracking-tight text-primary">
            {t('Control tower')}
          </h1>
          <HeaderSummary
            needsCount={needsCount}
            activeCount={activeCount}
            blockedCount={blockedCount}
          />
        </div>
      </div>
      <span className="hidden text-[12px] text-tertiary @[48rem]:inline" aria-live="polite">
        {asOf ? t('Updated {time}', { time: shortTime(asOf) }) : ''}
      </span>
      <IconButton
        label={t('Refresh')}
        icon={<RefreshCw aria-hidden className={clsx(fetching && 'animate-spin')} />}
        disabled={fetching}
        onClick={onRefresh}
      />
      <Button
        size="sm"
        variant={settingsOpen ? 'primary' : 'secondary'}
        aria-expanded={settingsOpen}
        onClick={onToggleSettings}
      >
        <SlidersHorizontal aria-hidden className="size-3.5" />
        {t('Rules and notices')}
        {settingsHighlight && !settingsOpen && (
          <span aria-hidden className="size-1.5 rounded-full bg-status-attention" />
        )}
      </Button>
      <Button size="sm" disabled={chatPending} onClick={onChat}>
        <MexeriquinhaImage art="berga" state="livre" size={20} className="size-5 object-contain" />
        {t('Chat with Berga')}
      </Button>
    </header>
  )
}

/** The needs-a-computer and stale-data bands under the header. */
export function TowerBanners({
  needsComputer,
  openComputers,
  stale,
  asOf,
  onRetry,
}: {
  needsComputer: boolean
  openComputers: (() => void) | undefined
  stale: boolean
  asOf: string
  onRetry: () => void
}) {
  return (
    <>
      {needsComputer && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-line-control/70 bg-surface-raised px-3.5 py-2.5 text-[12.5px]"
        >
          <span className="min-w-0 flex-1 text-secondary">
            {t(
              'Berga needs a computer with an AI account to chat. The Control tower works without AI.',
            )}
          </span>
          {openComputers && (
            <Button size="xs" onClick={openComputers}>
              {t('Connect a computer')}
            </Button>
          )}
        </div>
      )}
      {stale && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-status-warning/30 bg-status-warning/10 px-3.5 py-2.5 text-[12.5px] text-primary"
        >
          <span className="min-w-0 flex-1">
            {t('Could not refresh. Showing what was confirmed at {time}.', {
              time: shortTime(asOf) || '—',
            })}
          </span>
          <Button size="xs" variant="secondary" onClick={onRetry}>
            {t('Retry')}
          </Button>
        </div>
      )}
    </>
  )
}
