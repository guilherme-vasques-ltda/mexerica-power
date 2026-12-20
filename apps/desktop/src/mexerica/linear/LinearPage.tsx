import { useEffect, useMemo, useRef, useState } from 'react'

import { LINEAR_MAX_ACCOUNTS, LINEAR_NAME_MAX, linearKeyId } from '../../../shared/mexerica/linear'
import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { useTeamRole } from '../../hooks/useTeamRole'
import { t } from '../../i18n'
import { PERSONAL_CREDENTIALS_CHANGED } from '../../views/settings/personalCredentials'
import { ConnectorAccountsPage } from '../connector-accounts/ConnectorAccountsPage'
import { useOwnBots } from '../connector-accounts/use-own-bots'
import { useConnectionNames } from '../use-connection-names'

import { accountAccess, accountDetail } from './account-view'
import { LinearAccountExtra } from './LinearAccountExtra'
import { linearDescription, linearErrorText } from './copy'
import { LinearConnect } from './LinearConnect'
import { LinearLogo } from './LinearLogo'
import { LinearLoadError, LinearLoading } from './LinearParts'
import {
  linearFailed,
  refreshLinear,
  renameLinearAccountInCache,
  replaceLinearAccount,
  useDisconnectLinearAccount,
  useLinear,
  useSetLinearBot,
  useSetLinearNewBots,
} from './use-linear'

import type { LinearAccountView, LinearStatus } from '../../../shared/mexerica/linear'
import type { ConnectionNameTarget } from '../connection-names'
import type { AccountView } from '../connector-accounts/types'
import type { ConnectionNameEntry } from '../use-connection-names'
import type { ReactNode } from 'react'

/** The Linear page in Connectors: accounts of all sources, per-Bot actions and connecting another. */
export function LinearPage({ teamId, status }: { teamId: string; status: LinearStatus }) {
  const bots = useOwnBots(teamId)
  const role = useTeamRole(teamId)
  const isAdmin = role === 'ADMINISTRATOR'
  const setBot = useSetLinearBot(teamId)
  const setNewBots = useSetLinearNewBots(teamId)
  const disconnect = useDisconnectLinearAccount(teamId)
  const [adding, setAdding] = useState(false)
  const [leaving, setLeaving] = useState<LinearAccountView | null>(null)
  const [justAddedId, setJustAddedId] = useState<string | null>(null)
  const awaitingNew = useRef(false)
  const previousIds = useRef<string[] | null>(null)
  const oauthIds = useMemo(
    () =>
      status.accounts
        .filter((account) => account.source === 'oauth')
        .map((account) => account.id.slice('oauth:'.length)),
    [status.accounts],
  )
  const workspaceIds = useMemo(
    () =>
      status.accounts
        .filter((account) => account.source === 'workspace')
        .map((account) => account.id.slice('workspace:'.length)),
    [status.accounts],
  )
  const personalTargets = useMemo<ConnectionNameTarget[]>(
    () => (oauthIds.length > 0 ? [{ kind: 'personal', service: 'linear' }] : []),
    [oauthIds],
  )
  const teamTargets = useMemo<ConnectionNameTarget[]>(
    () =>
      workspaceIds.length > 0 ? [{ kind: 'team', teamId, service: 'linear', space: 'team' }] : [],
    [teamId, workspaceIds],
  )
  const personalNames = useConnectionNames(teamId, personalTargets, oauthIds)
  const teamNames = useConnectionNames(teamId, teamTargets, workspaceIds)

  useEffect(() => {
    const ids = status.accounts.map((account) => account.id)

    if (awaitingNew.current && previousIds.current !== null) {
      const added = ids.find((id) => !previousIds.current?.includes(id))

      if (added) {
        awaitingNew.current = false
        setJustAddedId(added)
        setAdding(false)
      }
    }
    previousIds.current = ids
  }, [status.accounts])

  const entryFor = (account: LinearAccountView): ConnectionNameEntry | undefined => {
    if (account.source === 'oauth') return personalNames?.get(account.id.slice('oauth:'.length))
    if (account.source === 'workspace') return teamNames?.get(account.id.slice('workspace:'.length))

    return undefined
  }

  const renameAccount = async (
    account: LinearAccountView,
    label: string,
    entry?: ConnectionNameEntry,
  ) => {
    const name = label === '' ? null : label

    try {
      if (account.source === 'key') {
        const updated = await window.api.mexericaLinearRenameKey(
          teamId,
          linearKeyId(account.id),
          name,
        )

        replaceLinearAccount(teamId, updated)
      } else if (entry) {
        const target: ConnectionNameTarget =
          account.source === 'oauth'
            ? { kind: 'personal', service: 'linear' }
            : { kind: 'team', teamId, service: 'linear', space: 'team' }

        await api.atlasRenameConnection(target, {
          id: entry.id,
          name,
          revision: entry.revision,
        })
        renameLinearAccountInCache(teamId, account.id, name ?? 'Linear')
      }
      refreshLinear(teamId)
    } catch (err) {
      linearFailed(t('Could not rename connection'), err)
      throw new Error('Could not rename connection', { cause: err })
    }
  }

  const views = status.accounts.map((account): AccountView => {
    const reconnect = account.status === 'reconnect'
    const entry = entryFor(account)
    const canRename = account.canManage && (account.source === 'key' || entry?.editable === true)
    const rename = canRename
      ? {
          defaultName: 'Linear',
          maxLength: LINEAR_NAME_MAX,
          onSave: (label: string) => renameAccount(account, label, entry),
        }
      : undefined
    const displayName = entry?.displayName ?? account.name
    const detail = accountDetail(account, displayName)
    const hasExtra = justAddedId === account.id || status.capabilities.grants
    const extra = hasExtra ? (
      <LinearAccountExtra
        account={account}
        justAdded={justAddedId === account.id}
        grants={status.capabilities.grants}
        pending={setNewBots.isPending}
        onNewBots={(verbs) => setNewBots.mutate({ accountId: account.id, verbs })}
      />
    ) : undefined

    return {
      key: account.id,
      name: displayName,
      ...(detail ? { detail } : {}),
      ...(account.source === 'workspace'
        ? {}
        : { detailNote: t('This account is only used when you talk directly to the Bot.') }),
      status: reconnect ? { text: t('Reconnect'), attention: true } : { text: t('Connected') },
      ...(rename ? { rename } : {}),
      ...(account.canManage
        ? { disconnect: { disabled: disconnect.isPending, onClick: () => setLeaving(account) } }
        : {}),
      ...(status.capabilities.grants ? { access: accountAccess(account, setBot) } : {}),
      ...(extra ? { extra } : {}),
    }
  })
  const keyOnly =
    !status.capabilities.oauth && !status.capabilities.workspace && status.capabilities.keys
  const hasDoor =
    status.capabilities.oauth || status.capabilities.workspace || status.capabilities.keys
  const showConnect = status.enabled && hasDoor && (views.length === 0 || adding)
  const maxed = views.length >= LINEAR_MAX_ACCOUNTS
  const footnote = maxed ? (
    <span className="block">{linearErrorText('too_many')}</span>
  ) : justAddedId === null ? (
    <span className="block">
      {t('Each account starts open to your Bots. Turn off the ones that should not use it.')}
    </span>
  ) : undefined

  return (
    <ConnectorAccountsPage
      logo={<LinearLogo size={40} />}
      smallLogo={<LinearLogo size={28} />}
      name="Linear"
      description={linearDescription()}
      notice={
        !status.enabled ? (
          <div className="plugin-notice" role="status">
            <p className="font-medium text-main">{t('Not turned on yet')}</p>
            <p>{t('An administrator needs to turn on Linear on this server.')}</p>
          </div>
        ) : (
          !hasDoor && (
            <div className="plugin-notice" role="status">
              <p className="font-medium text-main">{t('Not available on this server yet')}</p>
              <p>
                {t(
                  'To connect Linear, an administrator needs to set up sign-in with Linear or a safe place for personal keys on this server.',
                )}
              </p>
            </div>
          )
        )
      }
      accounts={views.length > 0 ? views : null}
      bots={bots}
      {...(status.enabled &&
        hasDoor &&
        views.length > 0 &&
        !adding && { add: { disabled: maxed, onClick: () => setAdding(true) } })}
      footnote={footnote}
    >
      {showConnect && (
        <section className="space-y-3">
          {views.length === 0 ? (
            <h3 className="text-[13px] font-medium text-main">
              {keyOnly ? t('Connect with a personal key') : t('Choose how to connect')}
            </h3>
          ) : adding && keyOnly ? (
            <h3 className="text-[13px] font-medium text-main">
              {t('Connect with a personal key')}
            </h3>
          ) : null}
          <LinearConnect
            teamId={teamId}
            capabilities={status.capabilities}
            isAdmin={isAdmin}
            onConnected={(account) => {
              setJustAddedId(account.id)
              setAdding(false)
            }}
            onStarted={() => {
              awaitingNew.current = true
            }}
          />
        </section>
      )}
      <ConfirmDialog
        open={leaving !== null}
        title={t('Disconnect {name}?', { name: leaving?.name ?? 'Linear' })}
        description={
          leaving?.source === 'key'
            ? t(
                'Bots lose access to this account right away, and Mexerica deletes the key. The key still exists in Linear until you delete it there.',
              )
            : t(
                'Bots lose access to this account right away. Your other {service} accounts stay connected.',
                { service: 'Linear' },
              )
        }
        confirmLabel={t('Disconnect')}
        destructive
        onClose={() => setLeaving(null)}
        onConfirm={() => {
          const target = leaving

          setLeaving(null)
          if (target) disconnect.mutate(target)
        }}
      />
    </ConnectorAccountsPage>
  )
}

/** Linear's page as Connectors opens it; an older server keeps the page it always had. */
export function LinearScreen({ teamId, fallback }: { teamId: string; fallback: ReactNode }) {
  const state = useLinear(teamId)

  useEffect(() => {
    const listener = () => refreshLinear(teamId)

    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, listener)

    return () => window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, listener)
  }, [teamId])

  if (state.isPending) return <LinearLoading />
  if (state.isError) {
    return <LinearLoadError error={state.error} onRetry={() => void state.refetch()} />
  }
  if (state.data === null) return <>{fallback}</>

  return <LinearPage teamId={teamId} status={state.data} />
}
