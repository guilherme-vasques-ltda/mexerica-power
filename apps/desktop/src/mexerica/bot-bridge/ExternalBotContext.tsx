// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { bridgeCall } from './useExternalBots'
import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

export function ExternalBotContext({
  teamId,
  channel,
  bots,
  refresh,
}: {
  teamId: string
  channel: string
  bots: BridgeLink[]
  refresh: () => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<string>()
  const sending = useRef(false)
  const grants = bots
    .map((bot) => ({ bot, grant: bot.conversations.find((c) => c.channel === channel) }))
    .filter((entry) => entry.grant !== undefined)

  if (!grants.length) return null
  const paused = grants.every(({ grant }) => grant?.paused)

  return (
    <>
      <button
        type="button"
        className="rounded px-2 py-1 text-xs text-secondary hover:bg-state-hover"
        onClick={() => setOpen(true)}
      >
        {paused ? t('External Bot paused') : t('Grok Bot · manual check')}
      </button>
      {open && (
        <Modal
          open
          title={t('External Bots')}
          width={410}
          onClose={() => {
            if (!sending.current) {
              setOpen(false)
              setConfirm(undefined)
            }
          }}
        >
          <div className="space-y-3 px-5 pb-5 text-sm">
            <p className="text-secondary">{t('The original Bot checks for messages manually.')}</p>
            {grants.map(({ bot, grant }) => (
              <section key={bot.id} className="space-y-2">
                <p>
                  {bot.name} · {bot.provider} · {bot.account}
                </p>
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
                    onClick={() => setConfirm(bot.id)}
                  >
                    {grant?.kind === 'direct' ? t('Disconnect') : t('Revoke access')}
                  </Button>
                </div>
                {confirm === bot.id && (
                  <div className="space-y-2">
                    <p>
                      {grant?.kind === 'direct'
                        ? t('Disconnect this Bot from all conversations?')
                        : t('Revoke this Bot’s access to this conversation?')}
                    </p>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy}
                      onClick={() =>
                        void act(bot.id, grant?.kind === 'direct' ? 'disconnect' : 'revoke')
                      }
                    >
                      {grant?.kind === 'direct' ? t('Disconnect') : t('Revoke access')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setConfirm(undefined)}
                    >
                      {t('Cancel')}
                    </Button>
                  </div>
                )}
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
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
