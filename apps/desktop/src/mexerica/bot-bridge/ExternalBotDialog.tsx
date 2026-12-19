// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { isBridgeId } from '../../../shared/mexerica/bot-bridge'
import { bridgeCall } from './useExternalBots'

export function ExternalBotDialog({
  teamId,
  close,
  connected,
}: {
  teamId: string
  close: () => void
  connected: (channel: string) => void
}) {
  const [name, setName] = useState('')
  const [account, setAccount] = useState('')
  const [credential, setCredential] = useState<string>()
  const [channel, setChannel] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [hasDraft, setHasDraft] = useState(false)
  const running = useRef(false)
  const draft = useRef<{ id: string; channel?: string } | undefined>(undefined)
  const open = useRef(true)

  useEffect(() => {
    open.current = true

    return () => {
      open.current = false
    }
  }, [])

  async function connect() {
    if (running.current || !name.trim() || !account.trim()) return
    running.current = true
    setBusy(true)
    let minted: string | undefined

    try {
      if (!draft.current) {
        const offer = await bridgeCall<{ id: string; code: string }>(teamId, {
          kind: 'invite',
          name: name.trim(),
          account: account.trim(),
        })

        if (!isBridgeId(offer.id)) throw new Error('Invalid invitation')
        const result = await bridgeCall<{ credential: string }>(teamId, {
          kind: 'enroll',
          id: offer.id,
          code: offer.code,
        })

        if (!/^[\w-]{43}$/u.test(result.credential)) throw new Error('Invalid credential')
        minted = result.credential
        draft.current = { id: offer.id }
        if (open.current) setHasDraft(true)
      }
      const saved = draft.current

      if (!saved.channel)
        saved.channel = (await api.agentCreateChannel(teamId, false, name.trim())).sessionId
      await bridgeCall(teamId, {
        kind: 'attach',
        id: saved.id,
        channel: saved.channel,
        mode: 'direct',
      })
      if (!open.current) return
      setChannel(saved.channel)
      if (minted) setCredential(minted)
    } catch (error) {
      if (open.current) {
        if (minted) setCredential(minted)
        toast.apiError(t('Could not connect the Bot'), error)
      }
    } finally {
      running.current = false
      if (open.current) setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={t('Connect external Bot')}
      width={475}
      onClose={() => {
        if (!running.current) close()
      }}
    >
      <div className="space-y-3 px-5 pb-5 text-sm">
        <p>{t('Connect your original Grok Bot. It keeps its tools and account in Grok.')}</p>
        {!channel && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              void connect()
            }}
          >
            <label className="grid gap-1">
              {t('Name')}
              <input
                value={name}
                maxLength={80}
                required
                disabled={busy || hasDraft}
                className="rounded border border-border bg-appBg p-2 focus:border-line-focus"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="grid gap-1">
              {t('Account label')}
              <input
                value={account}
                maxLength={80}
                required
                disabled={busy || hasDraft}
                className="rounded border border-border bg-appBg p-2 focus:border-line-focus"
                onChange={(event) => setAccount(event.target.value)}
              />
            </label>
            <Button type="submit" disabled={busy || !name.trim() || !account.trim()}>
              {t('Connect')}
            </Button>
          </form>
        )}
        {credential && (
          <div className="space-y-3">
            <p>
              {t(
                'In Grok, add the private connector and copy this Authorization header there. Do not paste it into a chat.',
              )}
            </p>
            <Button
              variant="secondary"
              onClick={() =>
                void navigator.clipboard
                  .writeText(`Bearer ${credential}`)
                  .catch((error) => toast.apiError(t('Could not copy'), error))
              }
            >
              {t('Copy Authorization header')}
            </Button>
            <p className="text-secondary">{t('The original Bot checks for messages manually.')}</p>
          </div>
        )}
        {channel && (
          <Button
            type="button"
            onClick={() => {
              setCredential(undefined)
              connected(channel)
            }}
          >
            {t('Open chat')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
