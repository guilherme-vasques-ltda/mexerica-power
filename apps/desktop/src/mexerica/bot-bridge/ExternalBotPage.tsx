// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { ConnectAiCrumbs } from '../connect-ai/ConnectAiCrumbs'

import { bridgeState, connectorUrl } from './connectionState'
import { forgetFreshCredential, freshCredential } from './freshCredential'
import { stateText, stateTone, useNow } from './stateText'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { ReactNode } from 'react'

const GROK_URL = 'https://grok.com/connectors'

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false)

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => {
            setDone(true)
            window.setTimeout(() => setDone(false), 2000)
          },
          (error: unknown) => toast.apiError(t('Could not copy'), error),
        )
      }
    >
      {done ? (
        <Check className="size-3.5" aria-hidden />
      ) : (
        <Copy className="size-3.5" aria-hidden />
      )}
      {done ? t('Copied') : label}
    </Button>
  )
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[12px] font-medium text-secondary"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">{children}</div>
    </li>
  )
}

/** The steps in Grok, each with what to copy. The value is offered only right after connecting. */
function ConnectSteps({ credential }: { credential?: string }) {
  const url = connectorUrl(window.api.apiUrlSync())
  const phrase = t('check my messages on Mexerica')

  return (
    <div className="space-y-3">
      <h2 className="text-[16px] font-semibold text-main">{t('How to connect')}</h2>
      <ol className="space-y-4 text-[13px] text-main">
        <Step n={1}>
          <p>{t('Open Grok and go to Connect apps → Add a custom connector.')}</p>
          <a
            href={GROK_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[13px] font-medium text-action-primary hover:underline"
          >
            {t('Open Grok')}
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </Step>
        <Step n={2}>
          <p>{t('Choose Remote HTTPS and paste this address:')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-surface-muted px-2 py-1.5 text-[12px]">
              {url}
            </code>
            <CopyButton value={url} label={t('Copy address')} />
          </div>
        </Step>
        <Step n={3}>
          <p>{t('Under Headers, type Authorization as the name and paste this value:')}</p>
          {credential ? (
            <div className="space-y-1">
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
        <Step n={4}>
          <p>{t('Save. Send your message here, then tell Grok:')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-md bg-surface-muted px-2 py-1.5 text-[12px]">{phrase}</code>
            <CopyButton value={phrase} label={t('Copy phrase')} />
          </div>
          <p className="text-[12px] text-tertiary">
            {t('The answer comes back to this chat. Each message waits up to 30 minutes for Grok.')}
          </p>
        </Step>
      </ol>
    </div>
  )
}

/** Grok reading by itself on a schedule: shown, but off until it is proven safe. */
function AutoRead() {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[16px] font-semibold text-main">{t('Let Grok read by itself')}</h2>
        <Switch checked={false} disabled label={t('Let Grok read by itself')} onChange={() => {}} />
      </div>
      <p className="text-[13px] text-secondary">
        {t(
          'Grok would check this chat every few minutes, without you asking. It stays off for now: first we need to make sure Grok, on its own, reads only this chat, stops for good when you disconnect, and only answers with text.',
        )}
      </p>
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
        <ConnectAiCrumbs
          home={title}
          onHome={onClose}
          trail={[{ label: t('Connection with Grok') }]}
        />
        {entries.map(({ bot, grant }) => {
          const state = bridgeState(bot, channel, now)
          const text = stateText(state, now)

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
              </header>
              <ConnectSteps credential={credential} />
              <AutoRead />
              <div className="space-y-2 border-t border-line-control/60 pt-4">
                {bot.expiresAt && (
                  <p className="text-[12px] text-tertiary">
                    {t('The connection lasts until {time}. After that, connect again.', {
                      time: new Date(bot.expiresAt).toLocaleString(locale, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }),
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
