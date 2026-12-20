// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { PageCrumbs } from '../shell/PageCrumbs'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { AgentLinkSection } from './AgentLinkSection'
import { agentService } from './agentState'
import { bridgeState, connectorUrl } from './connectionState'
import { GrokBell } from './GrokBell'
import { CONNECTOR_NAME } from './grokSetup'
import { CopyButton, Step } from './steps'
import { forgetFreshCredential, freshCredential } from './freshCredential'
import { stateText, stateTone, useNow } from './stateText'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

const GROK_URL = 'https://grok.com/connectors'

const shortDate = (at: string) =>
  new Date(at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })

/** The steps in Grok, each with what to copy. The value is offered only right after connecting. */
function ConnectSteps({ credential, legacy }: { credential?: string; legacy: boolean }) {
  const url = connectorUrl(window.api.apiUrlSync())

  const phrase = t('check my messages on Mexerica')

  return (
    <div className="space-y-3">
      <h2 className="text-[16px] font-semibold text-main">{t('How to connect')}</h2>
      <ol className="space-y-4 text-[13px] text-main">
        <Step n={1}>
          <p>{t('Open Grok and go to “Connect apps” → “Add a custom connector”.')}</p>
          <p>{t('Name it “{name}”.', { name: CONNECTOR_NAME })}</p>
          <div className="flex flex-wrap items-center gap-3">
            {window.api.mexericaOpenBotSetup && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  void window.api
                    .mexericaOpenBotSetup?.('grok')
                    .catch((error: unknown) => toast.apiError(t('Could not open Grok'), error))
                }
              >
                {t('Open Grok here')}
              </Button>
            )}
            <a
              href={GROK_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-action-primary hover:underline"
            >
              {t('Open in browser')}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
        </Step>
        <Step n={2}>
          <p>{t('Choose “Remote HTTPS” and paste the address of your Mexerica:')}</p>
          <CopyButton value={url} label={t('Copy address')} />
        </Step>
        <Step n={3}>
          {credential ? (
            <div className="space-y-1">
              <p>{t('Under Headers, type Authorization as the name and paste this value:')}</p>
              <CopyButton value={`Bearer ${credential}`} label={t('Copy value')} />
              <p className="text-[12px] text-tertiary">
                {t('It is shown only now. Paste it only in Grok, never in a chat.')}
              </p>
            </div>
          ) : (
            <p className="text-[12px] text-tertiary">
              {t(
                'The value was shown only when you connected. To get a new one, disconnect and connect again.',
              )}
            </p>
          )}
        </Step>
        {legacy && (
          <Step n={4}>
            <p>{t('Save. Send your message here, then tell Grok:')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded-md bg-surface-muted px-2 py-1.5 text-[12px]">{phrase}</code>
              <CopyButton value={phrase} label={t('Copy phrase')} />
            </div>
            <p className="text-[12px] text-tertiary">
              {t(
                'The answer comes back to this chat. Each message waits up to 30 minutes for Grok.',
              )}
            </p>
          </Step>
        )}
      </ol>
    </div>
  )
}

/** The connection with Grok as a page of the chat: what it is, the steps in Grok and its state. */
export function ExternalBotPage({
  teamId,
  channel,
  title,
  bots,
  refresh,
  onClose,
}: {
  teamId: string
  channel: string
  title: string
  bots: BridgeLink[]
  refresh: () => Promise<unknown>
  onClose: () => void
}) {
  const now = useNow()
  const [credential] = useState(() => freshCredential(channel))
  const [confirm, setConfirm] = useState<{ id: string; kind: 'revoke' | 'disconnect' }>()
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  useEffect(() => () => forgetFreshCredential(channel), [channel])
  const entries = bots
    .map((bot) => ({ bot, grant: bot.conversations.find((c) => c.channel === channel) }))
    .filter((entry) => entry.grant !== undefined)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin selectable">
      <div className="mx-auto w-full max-w-[640px] px-6 pt-6 pb-10">
        <PageCrumbs
          home={title}
          onHome={onClose}
          trail={[
            {
              label:
                entries[0] && isAgentLink(entries[0].bot)
                  ? t('Connection with {service}', { service: agentService(entries[0].bot) })
                  : t('Connection with Grok'),
            },
          ]}
        />
        {entries.map(({ bot, grant }) => {
          if (isAgentLink(bot))
            return (
              <AgentLinkSection
                key={bot.id}
                teamId={teamId}
                channel={channel}
                bot={bot}
                refresh={refresh}
                onClose={onClose}
              />
            )
          const state = bridgeState(bot, channel, now)
          const text = stateText(state, now)
          const ready = Boolean(bot.bell?.configured && typeof bot.seenAt === 'string')
          const bell = bot.bell && (
            <GrokBell
              bell={bot.bell}
              ready={ready}
              missed={state.kind === 'missed'}
              teamId={teamId}
              id={bot.id}
              refresh={refresh}
            />
          )

          return (
            <section key={bot.id} className="space-y-6">
              <header className="space-y-2">
                <h1 className="text-[22px] font-semibold text-main">{bot.name}</h1>
                <p
                  className="flex items-center gap-2 text-[13px] text-secondary"
                  aria-live="polite"
                >
                  <StatusDot tone={stateTone(state)} label={text} />
                  {text}
                </p>
                <p className="text-[13px] text-secondary">
                  {t(
                    'Grok Bot keeps running in Grok; Mexerica only carries the conversation to it.',
                  )}
                </p>
                <p className="text-[12px] text-tertiary">
                  {t('Grok needs a paid plan; a free trial works too.')}
                </p>
              </header>
              {ready ? (
                <>
                  {bell}
                  <details className="text-[13px]">
                    <summary className="cursor-pointer text-main">
                      {t('See the connection steps')}
                    </summary>
                    <div className="mt-3">
                      <ConnectSteps credential={credential} legacy={false} />
                    </div>
                  </details>
                </>
              ) : (
                <>
                  <ConnectSteps credential={credential} legacy={!bot.bell} />
                  {bell}
                </>
              )}
              <div className="space-y-2 border-t border-line-control/60 pt-4">
                {bot.expiresAt && (
                  <p className="text-[12px] text-tertiary">
                    {bot.renews
                      ? t(
                          'The connection renews by itself while Grok uses it. Unused, it ends on {time}.',
                          { time: shortDate(bot.expiresAt) },
                        )
                      : t('The connection lasts until {time}. After that, connect again.', {
                          time: shortDate(bot.expiresAt),
                        })}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {grant?.kind === 'room' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void act(bot.id, 'pause', !grant.paused)}
                    >
                      {grant.paused ? t('Resume in this group') : t('Pause in this group')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      setConfirm({
                        id: bot.id,
                        kind: grant?.kind === 'direct' ? 'disconnect' : 'revoke',
                      })
                    }
                  >
                    {grant?.kind === 'direct' ? t('Disconnect') : t('Revoke access')}
                  </Button>
                </div>
              </div>
            </section>
          )
        })}
      </div>
      <ConfirmDialog
        open={confirm !== undefined}
        title={
          confirm?.kind === 'disconnect'
            ? t('Disconnect this Bot from all conversations?')
            : t('Revoke this Bot’s access to this conversation?')
        }
        description={t('Remove the connector in Grok too.')}
        confirmLabel={confirm?.kind === 'disconnect' ? t('Disconnect') : t('Revoke access')}
        destructive
        onConfirm={async () => {
          if (confirm) await act(confirm.id, confirm.kind)
        }}
        onClose={() => setConfirm(undefined)}
      />
    </div>
  )

  async function act(id: string, kind: 'pause' | 'revoke' | 'disconnect', paused = false) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      await bridgeCall(
        teamId,
        kind === 'pause'
          ? { kind, id, channel, paused }
          : { kind: 'revoke', id, ...(kind === 'revoke' ? { channel } : {}) },
      )
      await refresh()
      setConfirm(undefined)
    } catch (error) {
      toast.apiError(t('Could not update the Bot'), error)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
}
