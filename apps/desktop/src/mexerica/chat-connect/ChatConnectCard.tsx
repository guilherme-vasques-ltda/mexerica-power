import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PLUGINS_BRAND_NAME } from '../brand'
import { catalogConnectError } from '../composio/contract'
import { refreshCatalog, showConnectError, useCatalogConnections } from '../composio/use-catalog'

import { finished, useCardBots } from './access'
import { ChatConnectAccess, ConnectedLine } from './ChatConnectAccess'
import { finish } from './finish'

import type {
  CatalogConnection,
  CatalogConnectionResult,
  CatalogService,
} from '../composio/contract'
import type { ConnectionEffect } from '../connection-policy-contract'

const plugins = { plugins: PLUGINS_BRAND_NAME }

/**
 * The Mexerica Plugins card: connect the service (sign-in or key, in a window over the app), or use a
 * connection the person already has; name it; choose the Bots that use it and what they may do. The
 * server checks all of it and answers the bot; the app never answers this card with words.
 */
export function ChatConnectCard({
  teamId,
  requestId,
  question,
  service,
  onOwnServer,
}: {
  teamId: string
  requestId: string
  question: string
  service: CatalogService
  /** Switches the card to the person's own MCP server instead. */
  onOwnServer: () => void
}) {
  const { sessionId, bots, thisBot } = useCardBots(teamId)
  const connections = useCatalogConnections(teamId, true)
  const [connection, setConnection] = useState<CatalogConnection | null>(null)
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [effects, setEffects] = useState<ConnectionEffect[]>(['read', 'create', 'edit'])
  const [busy, setBusy] = useState<'connect' | 'finish' | null>(null)
  const [otherAccount, setOtherAccount] = useState<string | null>(null)
  const [done, setDone] = useState<{ bots: number; forThisBot: boolean } | null>(null)
  const botIds = chosen ?? (thisBot ? [thisBot] : [])
  const existing = (connections ?? []).filter(
    (row) => row.toolkit === service.slug && row.status === 'active',
  )

  const pick = (row: CatalogConnection) => {
    setConnection(row)
    setName(row.name ?? row.displayName)
  }
  const settle = (result: CatalogConnectionResult) => {
    void refreshCatalog(teamId)
    if ('connection' in result) {
      pick(result.connection)

      return
    }
    const reason = catalogConnectError(result.error)

    if (reason === 'other_account' && result.state) setOtherAccount(result.state)
    else if (reason !== 'cancelled')
      showConnectError(reason === 'other_account' ? 'failed' : reason)
  }
  const connect = async () => {
    setBusy('connect')
    try {
      settle(await api.atlasConnectCatalogInWindow(teamId, service.slug))
    } catch (err) {
      toast.apiError(t('Could not connect the service'), err)
    } finally {
      setBusy(null)
    }
  }

  const keepAsNew = async (state: string) => {
    setOtherAccount(null)
    const result = await api.atlasCatalogConnectionAsNew(state)

    void refreshCatalog(teamId)
    if ('connection' in result) pick(result.connection)
    else showConnectError('failed')
  }
  const submit = async () => {
    if (!connection) return
    setBusy('finish')
    try {
      const result = await finish({
        teamId,
        sessionId,
        requestId,
        connection,
        name,
        botIds,
        effects,
      })

      void refreshCatalog(teamId)
      setDone(finished(result))
    } catch (err) {
      toast.apiError(t('Could not finish connecting'), err)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-line-control bg-surface-raised px-4 pb-3 pt-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div>
        <h3 className="text-[16px] font-semibold leading-[23px] tracking-[-0.01em] text-main">
          {question}
        </h3>
        <p className="text-[12.5px] text-secondary">
          {t('{service} with {plugins}', { service: service.name, ...plugins })}
        </p>
      </div>
      {done ? (
        <ConnectedLine done={done} />
      ) : connection ? (
        <>
          <label className="flex flex-col gap-1 text-[13px] text-main">
            {t('Connection name')}
            <InputGroup>
              <InputGroupInput
                maxLength={64}
                value={name}
                placeholder={connection.displayName}
                onChange={(event) => setName(event.target.value)}
              />
            </InputGroup>
          </label>
          <ChatConnectAccess
            bots={bots}
            thisBot={thisBot}
            botIds={botIds}
            onBots={setChosen}
            effects={effects}
            onEffects={setEffects}
            busy={busy !== null}
            onBack={() => setConnection(null)}
            onDone={() => void submit()}
          />
        </>
      ) : otherAccount ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-main">{t('Another account was connected')}</p>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void api.atlasForgetCatalogConnection(otherAccount)
                setOtherAccount(null)
              }}
            >
              {t('Cancel')}
            </Button>
            <Button size="sm" onClick={() => void keepAsNew(otherAccount)}>
              {t('Add as new')}
            </Button>
          </div>
        </div>
      ) : service.authState === 'needs_setup' ? (
        <p className="text-[13px] text-secondary">
          {t('This service needs setup on the server before it can be connected.')}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {existing.map((row) => (
            <Button key={row.id} variant="secondary" size="sm" onClick={() => pick(row)}>
              {t('Use {name}', { name: row.displayName })}
            </Button>
          ))}
          <Button size="sm" disabled={busy !== null} onClick={() => void connect()}>
            {service.authState === 'personal_key'
              ? t('Enter the key for {service}', { service: service.name })
              : t('Sign in to {service}', { service: service.name })}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy !== null} onClick={onOwnServer}>
            {t('Use my own MCP server')}
          </Button>
          {busy === 'connect' && (
            <span className="self-center text-[12px] text-tertiary">
              {t('Finish signing in. This card continues when you are done.')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
