import { useMutation } from '@tanstack/react-query'
import { useContext, useState } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { catalogStartRoute } from '../composio/contract'
import { refreshCatalog } from '../composio/use-catalog'

import { readConnectorDiagnostic } from './connector-diagnostic'
import { SharedConnectorReconnect } from './SharedConnectorReconnect'

import type { ConnectorDiagnostic as Diagnostic } from './connector-diagnostic'

function cause({ category, incomplete }: Diagnostic) {
  if (incomplete) return t('Incomplete answer')
  switch (category) {
    case 'auth_expired':
      return t('Authorization required')
    case 'forbidden':
    case 'policy_refusal':
      return t('Permission denied')
    case 'rate_limited':
      return t('Too many requests')
    case 'misconfigured':
      return t('Check the settings')
    case 'outcome_unknown':
      return t('Outcome unknown')
    case 'unreachable':
      return t('Not available')
  }
}

export function ConnectorDiagnostic({ initial }: { initial: Diagnostic }) {
  const conversation = useContext(CardConversationContext)
  const [current, setCurrent] = useState(initial)
  const [toolkit, setToolkit] = useState<string | null>(null)
  const [reconnected, setReconnected] = useState(false)
  const [status, setStatus] = useState<'available' | 'no_tools' | 'unavailable' | null>(null)
  const retry = useMutation(
    {
      mutationFn: async () => {
        if (!conversation || !current.connectionId) return
        const next = await window.api.mexericaProbeConnector({
          teamId: conversation.teamId,
          sessionId: conversation.sessionId,
          id: current.connectionId,
          provider: current.provider,
        })
        const failure = readConnectorDiagnostic(next)

        if (failure) {
          setCurrent(failure)
          setReconnected(false)
          const target = next.toolkit

          setToolkit(
            failure.reconnectable &&
              target &&
              failure.connectionId === current.connectionId &&
              catalogStartRoute(target) === 'start'
              ? target
              : null,
          )
          setStatus(null)
        } else {
          setToolkit(null)
          setStatus(
            next.status === 'available' || next.status === 'no_tools' ? next.status : 'unavailable',
          )
        }
      },
      onError: () => toast.error(t('Request failed.')),
      retry: false,
    },
    queryClient,
  )
  const reconnect = useMutation(
    {
      mutationFn: async () => {
        if (!conversation || !toolkit || !current.connectionId) return
        const result = await window.api.atlasConnectCatalogInWindow(
          conversation.teamId,
          toolkit,
          current.connectionId,
        )

        if (
          'connection' in result &&
          result.teamId === conversation.teamId &&
          result.connection.id === current.connectionId
        ) {
          setToolkit(null)
          setReconnected(true)
          void refreshCatalog(conversation.teamId)
        } else if (!('error' in result) || result.error !== 'access_denied') {
          toast.error(t('Could not connect the service'))
        }
      },
      onError: () => toast.error(t('Could not connect the service')),
      retry: false,
    },
    queryClient,
  )
  const success = status === 'available' || status === 'no_tools'
  const canProbe = current.provider !== 'mcp' || conversation?.isTeamAdmin === true
  const reason =
    status === 'available'
      ? t('Connected')
      : status === 'no_tools'
        ? t('No tools available')
        : status === 'unavailable'
          ? t('Not available')
          : cause(current)
  const http =
    status === null && !reconnected && current.httpStatus
      ? `HTTP ${String(current.httpStatus)}`
      : ''

  return (
    <div className="space-y-1.5 text-[12.5px] text-tertiary">
      <div aria-live="polite" className="break-words">
        {[current.appName, http, reconnected && !status ? t('Connected') : reason]
          .filter(Boolean)
          .join(' · ')}
      </div>
      {initial.category === 'outcome_unknown' && success && <div>{cause(initial)}</div>}
      {initial.incomplete && (
        <div>
          {t('It is not known whether the action was done. Check the result before trying again.')}
        </div>
      )}
      {current.shared && current.category === 'auth_expired' && conversation && (
        <SharedConnectorReconnect teamId={conversation.teamId} appName={current.appName} />
      )}
      {status === null && !reconnected && (
        <details>
          <summary className="w-fit cursor-pointer">{t('Details')}</summary>
          <div className="pt-1">
            {[cause(current), http, new Date(current.probeAt).toLocaleString(locale)]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </details>
      )}
      {conversation && (
        <div className="flex flex-wrap gap-2">
          {canProbe && current.connectionId && current.retryable && !success && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={retry.isPending || reconnect.isPending}
              onClick={() => retry.mutate()}
            >
              {t('Try again')}
            </Button>
          )}
          {toolkit && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={retry.isPending || reconnect.isPending}
              onClick={() => reconnect.mutate()}
            >
              {t('Reconnect')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
