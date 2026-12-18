// Private conversations (MEP-396 pilot): one person and one bot, text only.
// The room key and device key stay in the main process; this view only sends
// text for main to seal and receives opened text to show. Nothing here is
// persisted: the room id lives only while this panel is open.
import { Lock } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { hostUnavailableText, privateFailureText } from './failure'
import { usePrivateCapabilities } from './use-private-room'

import type { PrivateHost, PrivateMessage } from './contract'

const POLL_MS = 4000

export function PrivateConversationSection({
  botSessionId,
  botRuntimeId,
}: {
  botSessionId: string
  botRuntimeId?: string
}) {
  const capabilities = usePrivateCapabilities()
  const [open, setOpen] = useState(false)

  if (!capabilities.privateRooms) return null

  return (
    <SummarySection title={t('Private conversation')}>
      <SummaryRow
        icon={<Lock className="size-3.5" strokeWidth={1.8} />}
        label={t('New private conversation')}
        onClick={() => setOpen(true)}
      />
      <Modal
        open={open}
        title={t('Private conversation')}
        width={560}
        fillHeight
        onClose={() => setOpen(false)}
      >
        {open && (
          <PrivateRoomView
            botSessionId={botSessionId}
            botRuntimeId={botRuntimeId}
            onClose={() => setOpen(false)}
          />
        )}
      </Modal>
    </SummarySection>
  )
}

function PrivateRoomView({
  botSessionId,
  botRuntimeId,
  onClose,
}: {
  botSessionId: string
  botRuntimeId?: string
  onClose: () => void
}) {
  const [room, setRoom] = useState<string | null>(null)
  const [messages, setMessages] = useState<PrivateMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [hostPending, setHostPending] = useState<PrivateHost | null>(null)
  const afterRef = useRef(0)

  const readNow = useCallback(async () => {
    if (!room) return

    try {
      const read = await window.api.mexericaPrivateRead(room, afterRef.current)

      afterRef.current = read.nextAfter
      if (read.messages.length) setMessages((prev) => [...prev, ...read.messages])
    } catch {
      setFailed(true)
    }
  }, [room])

  useEffect(() => {
    if (!room) return
    void readNow()
    const timer = setInterval(() => void readNow(), POLL_MS)

    return () => clearInterval(timer)
  }, [room, readNow])

  const showStartError = (err: unknown) => {
    setFailed(true)
    toast.apiError(t('Could not start the private conversation'), err, {
      safeDescription: privateFailureText,
    })
  }

  const begin = async (confirmed?: { deviceId: string; fingerprint: string }) => {
    setBusy(true)
    setFailed(false)
    try {
      const created = await window.api.mexericaPrivateCreate(botSessionId, botRuntimeId, confirmed)

      afterRef.current = 0
      setRoom(created.room)
      setHostPending(null)
    } catch (err) {
      showStartError(err)
    } finally {
      setBusy(false)
    }
  }

  const start = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const host = await window.api.mexericaPrivateHost(botRuntimeId)

      if (host.needsConfirmation) {
        setHostPending(host)
        setBusy(false)

        return
      }
      await begin()
    } catch (err) {
      showStartError(err)
      setBusy(false)
    }
  }

  const send = async () => {
    const text = draft.trim()

    if (!room || !text || busy) return
    setBusy(true)
    setDraft('')
    setMessages((prev) => [...prev, { role: 'user', text }])
    try {
      await window.api.mexericaPrivateSend(room, text)
      void readNow()
    } catch (err) {
      setFailed(true)
      toast.apiError(t('Could not send the message'), err, { safeDescription: privateFailureText })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <p className="text-sm text-secondary">
        {t('Only you and this Bot can read this conversation. The server keeps it sealed.')}
      </p>
      {!room ? (
        <div className="flex flex-col gap-3">
          {hostPending ? (
            <>
              <p className="text-sm text-secondary">
                {t('This vault device receives the room key')}
              </p>
              <p className="text-sm text-main">{hostPending.name || t('Bot computer')}</p>
              <p className="font-mono text-sm text-secondary">{hostPending.fingerprint}</p>
              <p className="text-sm text-secondary">
                {t('Compare this fingerprint with the Bot computer screen, then confirm.')}
              </p>
              <div>
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() =>
                    void begin({
                      deviceId: hostPending.deviceId,
                      fingerprint: hostPending.fingerprint,
                    })
                  }
                >
                  {t('Use this device')}
                </Button>
              </div>
            </>
          ) : (
            <div>
              <Button variant="primary" disabled={busy} onClick={() => void start()}>
                {t('Start private conversation')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto" aria-live="polite">
            {messages.length === 0 && <p className="text-sm text-secondary">{t('Loading…')}</p>}
            {messages.map((message, index) => (
              <div
                key={index}
                className={
                  message.role === 'user' ? 'self-end max-w-[85%]' : 'self-start max-w-[85%]'
                }
              >
                <p className="mb-0.5 text-xs text-secondary">
                  {message.role === 'user' ? t('You') : t('Bot')}
                </p>
                <p className="whitespace-pre-wrap rounded-lg bg-state-hover px-3 py-2 text-sm">
                  {message.unavailable ? hostUnavailableText() : message.text}
                </p>
              </div>
            ))}
            {failed && <p className="text-sm text-secondary">{t('Something went wrong')}</p>}
          </div>
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  void send()
                }
              }}
              rows={2}
              className="min-w-0 flex-1 rounded-md border border-line-control bg-transparent px-3 py-2 text-sm text-main outline-none focus:border-line-focus"
              aria-label={t('Message')}
            />
            <Button variant="primary" disabled={busy || !draft.trim()} onClick={() => void send()}>
              {t('Send')}
            </Button>
          </div>
        </>
      )}
      <div>
        <Button variant="ghost" onClick={onClose}>
          {t('Close')}
        </Button>
      </div>
    </div>
  )
}
