import clsx from 'clsx'

import { parseAtlasError } from '../../api/errors'
import { ChatColumn } from '../../components/agent/panel/ChatColumn'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ProviderMark } from '../plugins/ProviderMark'
import '../plugins/plugins.css'

import { capyReason } from './personal-capy-failure'
import { root, useCapyHealth } from './personal-capy-health'
import { lastUpdated, reasonText } from './personal-capy-text'

import type { CapyHealth } from './personal-capy-health'
import type { ReadOp, Scope, useCapyPages } from './personal-capy-queries'
import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'

const faceSizes = {
  row: {
    emoji: 'size-6 text-[14px]',
    mark: '[&_.plugin-provider-mark]:size-6 [&_.plugin-provider-mark]:basis-6',
  },
  // The size of a face beside a message, as in a Bot's chat.
  post: {
    emoji: 'size-[33px] text-[18px]',
    mark: '[&_.plugin-provider-mark]:size-[33px] [&_.plugin-provider-mark]:basis-[33px]',
  },
}

/** The Captain's emoji face; the Capy mark when it has none that can be drawn. */
export function CapyAvatar({
  face,
  size = 'row',
}: {
  face?: { emoji: string; background?: string }
  size?: keyof typeof faceSizes
}) {
  if (!face)
    return (
      <span
        className={clsx(
          'inline-flex shrink-0 [&_.plugin-provider-mark]:rounded-full',
          faceSizes[size].mark,
        )}
      >
        <ProviderMark provider="capy" decorative />
      </span>
    )

  return (
    <span
      aria-hidden
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-surface-muted leading-none',
        faceSizes[size].emoji,
      )}
      style={face.background ? { backgroundColor: face.background } : undefined}
    >
      {face.emoji}
    </span>
  )
}

const bone = 'animate-pulse bg-surface-muted motion-reduce:animate-none'

/** A conversation still being read, in its own shape. */
export function ConversationSkeleton() {
  return (
    <ChatColumn className="min-h-0 flex-1 overflow-hidden py-4">
      <div role="status" aria-label={t('Loading…')} className="space-y-4">
        <div className={`ms-auto h-10 w-2/5 rounded-2xl ${bone}`} />
        <div className="flex items-start gap-2.5">
          <div className={`size-[33px] shrink-0 rounded-full ${bone}`} />
          <div className={`h-20 w-3/5 rounded-2xl ${bone}`} />
        </div>
      </div>
    </ChatColumn>
  )
}

/** Said above the message box while what is on screen is older than the last attempt. */
export function StaleNotice({ health }: { health: CapyHealth }) {
  if (!health.failure || !health.lastSuccessAt) return null

  return (
    <p role="status" className="pb-1 text-[12px] text-secondary">
      {reasonText(health.failure)} {lastUpdated(health.lastSuccessAt)}
    </p>
  )
}

export function QueryState({
  query,
  scope,
  op,
  server = false,
  keyForm,
}: {
  query: UseQueryResult
  scope: Scope
  op: ReadOp
  server?: boolean
  /** Where the screen has no Manage of its own, the place to paste a new key. */
  keyForm?: ReactNode
}) {
  const { lastSuccessAt } = useCapyHealth(scope, op)
  const reason = query.isError ? capyReason(query.error) : undefined
  const code = parseAtlasError(query.error).code
  const denied =
    code === 'agent_unauthorized' || code === 'bridge_session_required' || code === 'unauthorized'

  return (
    <div className="space-y-2 text-[13px] text-secondary">
      <p role="status">
        {!query.isError
          ? t('Loading…')
          : reason
            ? reasonText(reason)
            : denied
              ? t('No access')
              : server
                ? t('Could not reach the server. Try again.')
                : t('Could not reach {service}. Try again in a moment.', { service: 'Capy' })}
      </p>
      {reason && lastSuccessAt && <p>{lastUpdated(lastSuccessAt)}</p>}
      {query.isError && reason === 'connection_changed' ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void queryClient.resetQueries({ queryKey: root(scope) })}
        >
          {t('Reload')}
        </Button>
      ) : (
        query.isError &&
        reason !== 'key_refused' &&
        reason !== 'captain_gone' && (
          <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        )
      )}
      {reason === 'key_refused' && keyForm}
    </div>
  )
}

export function PageActions({
  pages,
  next,
}: {
  pages: ReturnType<typeof useCapyPages>
  next: string | null
}) {
  return (
    <div className="flex gap-2">
      {pages.canBack && (
        <Button size="sm" variant="ghost" onClick={pages.back}>
          {t('Back')}
        </Button>
      )}
      {next && pages.canNext(next) && (
        <Button size="sm" variant="secondary" onClick={() => pages.next(next)}>
          {t('Next')}
        </Button>
      )}
    </div>
  )
}
