import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useState } from 'react'

import { api } from '../../api'
import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { PLUGINS_BRAND_NAME } from '../brand'
import { catalogConnectError } from '../composio/contract'
import { refreshCatalog, showConnectError, useCatalogConnections } from '../composio/use-catalog'
import { CONNECTION_EFFECTS } from '../connection-policy-contract'

import { chatConnectBots } from './contract'
import { finish } from './finish'

import type {
  CatalogConnection,
  CatalogConnectionResult,
  CatalogService,
} from '../composio/contract'
import type { ConnectionEffect } from '../connection-policy-contract'

const effectLabel = (effect: ConnectionEffect) =>
  ({
    read: t('Read|connection permission'),
    create: t('Create|connection permission'),
    edit: t('Edit|connection permission'),
    delete: t('Delete|connection permission'),
  })[effect]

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
}: {
  teamId: string
  requestId: string
  question: string
  service: CatalogService
}) {
  const conversation = useContext(CardConversationContext)
  const sessionId = conversation?.sessionId ?? ''
  const connections = useCatalogConnections(teamId, true)
  const rows = useQuery(agentSessionsQuery(teamId), queryClient).data ?? []
  const { bots, thisBot } = chatConnectBots(rows, sessionId, (row) => isBotRow(row))
  const [connection, setConnection] = useState<CatalogConnection | null>(null)
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [effects, setEffects] = useState<ConnectionEffect[]>(['read', 'create', 'edit'])
  const [busy, setBusy] = useState<'connect' | 'finish' | null>(null)
  const [otherAccount, setOtherAccount] = useState<string | null>(null)
  const [inBrowser, setInBrowser] = useState<string | null>(null)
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
    if (result.error === 'in_browser' && result.state) {
      setInBrowser(result.state)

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

  // A flow moved to the browser comes back through the app's link; this card picks up its own.
  useEffect(() => {
    if (!inBrowser) return

    return api.onCatalogConnectionDeepLink((result) => {
      if (result.state !== inBrowser) return
      setInBrowser(null)
      settle(result)
    })
  })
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
      if ('refused' in result) {
        toast.error(t('Could not finish connecting'), t('This Bot cannot use what you chose.'))
      } else if ('saved' in result) {
        toast.error(
          t('Could not finish connecting'),
          t('It was enabled for {count} of the Bots before it failed. Check them in Bot details.', {
            count: result.saved,
          }),
        )
      } else {
        setDone({ bots: result.answered.bots.length, forThisBot: result.answered.forThisBot })
      }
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
        <p className="text-[13px] text-main">
          {done.forThisBot
            ? t('Connected. Enabled for {count} Bots, this one included.', { count: done.bots })
            : t('Connected. This Bot is not enabled to use it.')}
        </p>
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
          <fieldset className="flex flex-col gap-1.5">
            <legend className="pb-1 text-[13px] text-main">{t('Which Bots use it?')}</legend>
            {bots.length === 0 && (
              <p className="text-[12.5px] text-secondary">{t('You have no Bots to enable.')}</p>
            )}
            {bots.map((bot) => (
              <label key={bot.id} className="flex items-center gap-2 text-[13px] text-main">
                <Checkbox
                  checked={botIds.includes(bot.id)}
                  onCheckedChange={(on) =>
                    setChosen(on ? [...botIds, bot.id] : botIds.filter((id) => id !== bot.id))
                  }
                />
                {bot.id === thisBot ? t('{name} (this chat)', { name: bot.title }) : bot.title}
              </label>
            ))}
          </fieldset>
          {botIds.length > 0 && (
            <fieldset className="flex flex-wrap gap-3">
              <legend className="pb-1 text-[13px] text-main">{t('What they may do')}</legend>
              {CONNECTION_EFFECTS.map((effect) => (
                <label key={effect} className="flex items-center gap-1.5 text-[13px] text-main">
                  <Checkbox
                    checked={effects.includes(effect)}
                    onCheckedChange={(on) =>
                      setEffects(on ? [...effects, effect] : effects.filter((e) => e !== effect))
                    }
                  />
                  {effectLabel(effect)}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setConnection(null)}>
              {t('Back')}
            </Button>
            <Button
              size="sm"
              disabled={busy !== null || (botIds.length > 0 && effects.length === 0)}
              onClick={() => void submit()}
            >
              {t('Done')}
            </Button>
          </div>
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
          {(busy === 'connect' || inBrowser) && (
            <span className="self-center text-[12px] text-tertiary">
              {inBrowser
                ? t('Finish in your browser. This card continues when you come back.')
                : t('Finish in the window that opened.')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
