import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { SkeletonReveal } from '../../components/SkeletonReveal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { connectedAppsQuery } from './query'

import type { ConnectedApp, LegacyTool } from '../../../shared/mexerica/connected-apps'

const CARD = 'rounded-lg border border-line-control/70 bg-surface px-4 py-3'
const DATE = { dateStyle: 'medium', timeStyle: 'short' } as const

const appName = (connection: ConnectedApp | LegacyTool) => connection.app ?? t('An app')

function Address({ address }: { address: string | null }) {
  if (!address)
    return (
      <p className="text-[12.5px] text-tertiary">
        {t('This server is not accepting new connections.')}
      </p>
    )
  const copy = () =>
    navigator.clipboard.writeText(address).then(
      () => toast.success(t('Copied')),
      () => toast.error(t('Could not copy')),
    )

  return (
    <div className={CARD}>
      <h2 className="text-[13.5px] font-medium text-main">{t('Connect an app')}</h2>
      <p className="mt-0.5 text-[12.5px] text-tertiary">
        {t(
          'Paste this address where the app asks for an MCP server. The browser opens for you to sign in and choose your Bots.',
        )}
      </p>
      <div className="mt-2 flex items-center gap-3">
        <code
          dir="ltr"
          className="min-w-0 flex-1 select-text break-all text-[12.5px] text-secondary"
        >
          {address}
        </code>
        <Button type="button" size="sm" variant="secondary" onClick={() => void copy()}>
          {t('Copy')}
        </Button>
      </div>
    </div>
  )
}

function Connection({
  connection,
  onRevoke,
}: {
  connection: ConnectedApp | LegacyTool
  onRevoke: () => void
}) {
  const place = connection.legacy
    ? connection.destination
    : connection.destination
      ? `${connection.destination} · ${connection.team}`
      : connection.team
  const read = connection.legacy
    ? null
    : connection.lastReadAt
      ? t('Last read: {date}', { date: clockLabel(connection.lastReadAt, DATE) })
      : t('Not read yet')

  return (
    <li className={`${CARD} flex items-center gap-4`}>
      <div className="min-w-0 flex-1 text-[12.5px] text-tertiary">
        <p className="truncate text-[13.5px] font-medium text-main">
          <bdi>{appName(connection)}</bdi>
        </p>
        <p className="mt-0.5 break-words">
          <bdi>{place}</bdi>
        </p>
        <p className="mt-0.5 break-words text-secondary">
          {connection.legacy ? (
            <>
              <bdi>/mcp</bdi> ·{' '}
              {t('Can answer questions, approve actions and start Jobs on your behalf.')}
            </>
          ) : (
            <bdi>{connection.bots.join(', ')}</bdi>
          )}
        </p>
        <p className="mt-0.5">
          {connection.legacy ? (
            <>
              {t('Last used')} · {clockLabel(connection.lastUsedAt, DATE)}
            </>
          ) : (
            <>
              {t('Access until {date}', { date: clockLabel(connection.expiresAt, DATE) })} · {read}
            </>
          )}
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-label={`${t('Revoke access')}: ${appName(connection)}`}
        onClick={onRevoke}
      >
        {t('Revoke access')}
      </Button>
    </li>
  )
}

/** The apps that read the name and state of this person's Bots, and the way to end each one. */
export function ConnectedAppsSection({ userId }: { userId: string }) {
  useClockPresentation()
  const listed = useQuery(connectedAppsQuery(userId), queryClient)
  const [confirming, setConfirming] = useState<ConnectedApp | LegacyTool | null>(null)
  const revoke = useMutation(
    {
      mutationFn: (id: string) => window.api.mexericaRevokeConnectedApp(id),
      onSuccess: () => toast.success(t('Access revoked')),
      onError: (error) => toast.apiError(t('Could not revoke the access'), error),
      onSettled: () => queryClient.invalidateQueries(connectedAppsQuery(userId)),
    },
    queryClient,
  )
  const connections = [...(listed.data?.tools ?? []), ...(listed.data?.connections ?? [])]

  return (
    <div>
      <SectionHeader
        title={t('Connected apps')}
        description={
          listed.data?.tools?.length
            ? 'MCP · OAuth'
            : t('See which apps can read your Bots and end their access.')
        }
      />
      {listed.isError ? (
        <LoadFailed
          message={t('Could not load the connected apps.')}
          onRetry={() => void listed.refetch()}
        />
      ) : (
        <SkeletonReveal
          ready={listed.data !== undefined}
          skeleton={<div aria-busy="true" className="h-[60px] rounded-lg bg-surface-muted" />}
        >
          <Address address={listed.data?.address ?? null} />
          {connections.length > 0 ? (
            <ul className="mt-6 space-y-2">
              {connections.map((connection) => (
                <Connection
                  key={connection.id}
                  connection={connection}
                  onRevoke={() => setConfirming(connection)}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-6 text-[12.5px] text-tertiary">{t('No app is connected.')}</p>
          )}
        </SkeletonReveal>
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={t('Revoke access for {app}?', { app: confirming ? appName(confirming) : '' })}
        description={
          confirming?.legacy
            ? t('This ends all sessions for this MCP client.')
            : t('It stops reading your Bots right away. What it already received may stay with it.')
        }
        confirmLabel={t('Revoke access')}
        destructive
        onConfirm={async () => {
          // The toast says what failed, so the dialog just closes.
          if (confirming) await revoke.mutateAsync(confirming.id).catch(() => null)
        }}
        onClose={() => setConfirming(null)}
      />
    </div>
  )
}
