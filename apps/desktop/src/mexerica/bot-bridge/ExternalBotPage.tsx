// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { PageCrumbs } from '../shell/PageCrumbs'

import { isAgentLink } from '../../../shared/mexerica/bot-bridge'

import { AgentLinkSection } from './AgentLinkSection'
import { connectionTitle } from './agentState'
import { bridgeState, conversationCheckIn } from './connectionState'
import { checkInText } from './deliveryText'
import { GrokBell } from './GrokBell'
import { ConnectSteps } from './GrokSteps'
import { DotsSection } from './DotsSection'
import { MuseSection } from './MuseSection'
import { PendingRequests } from './PendingRequests'
import { RoundTripTest } from './RoundTripTest'
import { forgetFreshCredential, freshCredential } from './freshCredential'
import { stateText, stateTone, useNow } from './stateText'
import { bridgeCall, useExternalCapabilities } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { AgentPersistedMessage } from '../../api/agent-types'

const shortDate = (at: string) =>
  new Date(at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })

/** The connection with Grok as a page of the chat: what it is, the steps in Grok and its state. */
export function ExternalBotPage({
  teamId,
  channel,
  title,
  bots,
  refresh,
  messages = [],
  onClose,
  onOpenChat,
}: {
  teamId: string
  channel: string
  title: string
  bots: BridgeLink[]
  refresh: () => Promise<unknown>
  messages?: AgentPersistedMessage[]
  onClose: () => void
  /** Opens another chat (a new chat with the same Captain). */
  onOpenChat?: (channel: string) => void
}) {
  const now = useNow()
  const offer = useExternalCapabilities(teamId)
  const [confirm, setConfirm] = useState<{
    id: string
    kind: 'revoke' | 'disconnect'
    provider?: BridgeLink['providerId']
  }>()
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
            { label: entries.length === 1 ? connectionTitle(entries[0]?.bot) : t('Connections') },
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
                onOpenChat={onOpenChat ?? onClose}
              />
            )
          const state = bridgeState(bot, channel, now)
          const text = stateText(state, now)
          const credential = freshCredential(channel, bot.id)
          const checkIn = conversationCheckIn(bot, channel)
          const ready = Boolean(
            bot.bell?.configured &&
            typeof (checkIn === undefined ? bot.seenAt : checkIn) === 'string',
          )
          // One test at a time: the question covers the notice once the Agent has come by.
          const roundTrip =
            offer.requestReceipts === 1 &&
            grant?.kind === 'direct' &&
            !grant.paused &&
            typeof checkIn === 'string'
          const bell = bot.bell && (
            <GrokBell
              bell={bot.bell}
              ready={ready}
              noticeTest={!roundTrip}
              missed={state.kind === 'missed'}
              teamId={teamId}
              id={bot.id}
              refresh={refresh}
            />
          )

          return (
            <section key={bot.id} className="space-y-6">
              {bot.providerId === 'dots' ? (
                <DotsSection
                  teamId={teamId}
                  channel={channel}
                  bot={bot}
                  credential={credential}
                  editHours={offer.schedule}
                  refresh={refresh}
                />
              ) : bot.providerId === 'muse' ? (
                <MuseSection
                  teamId={teamId}
                  channel={channel}
                  bot={bot}
                  credential={credential}
                  byLink={offer.privateAddress.includes('muse')}
                />
              ) : (
                <>
                  <header className="space-y-2">
                    <h1 className="text-[22px] font-semibold text-main">{bot.name}</h1>
                    <p
                      className="flex items-center gap-2 text-[13px] text-secondary"
                      aria-live="polite"
                    >
                      <StatusDot tone={stateTone(state)} label={text} />
                      {text}
                    </p>
                    {state.kind === 'missed' && checkIn !== undefined && (
                      <p className="text-[13px] text-secondary">{checkInText(checkIn, now)}</p>
                    )}
                    <PendingRequests bots={[bot]} channel={channel} />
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
                          <ConnectSteps credential={credential} />
                        </div>
                      </details>
                    </>
                  ) : (
                    <>
                      <ConnectSteps credential={credential} />
                      {bell}
                    </>
                  )}
                </>
              )}
              {roundTrip && (
                <RoundTripTest
                  key={bot.id}
                  teamId={teamId}
                  channel={channel}
                  bot={bot}
                  messages={messages}
                  refresh={refresh}
                  onOpenConversation={onClose}
                />
              )}
              <div className="space-y-2 border-t border-line-control/60 pt-4">
                {bot.expiresAt && (
                  <p className="text-[12px] text-tertiary">
                    {bot.renews
                      ? bot.providerId === 'dots'
                        ? t(
                            'The connection renews by itself while Dots uses it. Unused, it ends on {time}.',
                            { time: shortDate(bot.expiresAt) },
                          )
                        : bot.providerId === 'muse'
                          ? t(
                              'The connection renews by itself while Muse uses it. Unused, it ends on {time}.',
                              { time: shortDate(bot.expiresAt) },
                            )
                          : t(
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
                      {grant.paused ? t('Resume in this channel') : t('Pause in this channel')}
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
                        provider: bot.providerId,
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
        description={
          confirm?.provider === 'dots'
            ? t('Remove the plugin in ChatGPT too.')
            : confirm?.provider === 'muse'
              ? t('Remove the connector in Muse too.')
              : t('Remove the connector in Grok too.')
        }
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
