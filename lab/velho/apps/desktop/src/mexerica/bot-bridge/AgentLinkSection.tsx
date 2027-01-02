// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { AgentConnectDialog } from './AgentConnectDialog'
import { agentProviderOf, agentService, agentStateText, agentStateTone } from './agentState'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

/** A chat with a Capy Captain or with Devin, as a page: where it stands and how to end it. */
export function AgentLinkSection({
  teamId,
  channel,
  bot,
  refresh,
  onClose,
  onOpenChat,
}: {
  teamId: string
  channel: string
  bot: BridgeLink
  refresh: () => Promise<unknown>
  onClose: () => void
  /** Opens another chat, when the person starts a new one from here. */
  onOpenChat: (channel: string) => void
}) {
  const [confirm, setConfirm] = useState(false)
  const [dialog, setDialog] = useState<'key' | 'pick'>()
  const service = agentService(bot)
  const text = agentStateText(bot, channel)

  return (
    <section className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-[22px] font-semibold text-main">{bot.name}</h1>
        <p className="flex items-center gap-2 text-[13px] text-secondary" aria-live="polite">
          <StatusDot tone={agentStateTone(bot)} label={text} />
          {text}
        </p>
        <p className="text-[13px] text-secondary">
          {t('{name} keeps running in {service}; Mexerica only carries the conversation to it.', {
            name: bot.name,
            service,
          })}
        </p>
        <p className="text-[12px] text-tertiary">
          {t(
            'After each message, Mexerica reads the answers for a few hours. What runs in {service} uses your {service} account.',
            { service },
          )}
        </p>
      </header>
      {bot.agent?.failed && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setDialog(bot.agent?.failed === 'unauthorized' ? 'key' : 'pick')}
        >
          {bot.agent.failed === 'unauthorized' ? t('Paste a new key') : t('Start a new chat')}
        </Button>
      )}
      <div className="space-y-2 border-t border-line-control/60 pt-4">
        {bot.expiresAt && (
          <p className="text-[12px] text-tertiary">
            {t('The chat stays connected while you use it. Unused, it ends on {time}.', {
              time: new Date(bot.expiresAt).toLocaleString(locale, {
                dateStyle: 'short',
                timeStyle: 'short',
              }),
            })}
          </p>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(true)}>
          {t('Disconnect')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('Disconnect this chat from {service}?', { service })}
        description={t('Mexerica stops sending and reading. The conversation stays in {service}.', {
          service,
        })}
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={async () => {
          try {
            await bridgeCall(teamId, { kind: 'revoke', id: bot.id })
            await refresh()
            setConfirm(false)
            onClose()
          } catch (error) {
            toast.apiError(t('Could not update the Bot'), error)
          }
        }}
        onClose={() => setConfirm(false)}
      />
      {dialog && (
        <AgentConnectDialog
          teamId={teamId}
          provider={agentProviderOf(bot)}
          keyOnly={dialog === 'key'}
          onClose={() => {
            setDialog(undefined)
            void refresh()
          }}
          onCreated={(created) => {
            setDialog(undefined)
            void refresh()
            onOpenChat(created)
          }}
        />
      )}
    </section>
  )
}
