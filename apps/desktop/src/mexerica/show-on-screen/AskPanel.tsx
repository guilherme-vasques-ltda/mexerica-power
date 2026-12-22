import { Check, Loader2, Square, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { MAX_QUESTION_CHARS } from '../../../shared/mexerica/show-on-screen'
import { formatElapsed } from '../../components/agent/panel/voiceDictation'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { noticeText } from './notices'

import type { PanelAction, PanelView } from '../../../shared/mexerica/show-on-screen'
import type { ReactNode } from 'react'

type Act = (action: PanelAction) => void
type Preview = Extract<PanelView, { kind: 'preview' }>

const SENT_MS = 2_500
const NOTICE_MS = 12_000
/** Keys meant for the app the person was typing in must not send what just took the focus. */
const SETTLE_MS = 1_000

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)

    return () => clearInterval(timer)
  }, [])

  return (
    <span className="shrink-0 text-[12px] tabular-nums text-secondary" aria-hidden>
      {formatElapsed(Math.max(0, now - since))}
    </span>
  )
}

function DestinationLine({ label }: { label: string }) {
  return (
    <p className="truncate text-[12px] text-secondary" title={label}>
      {t('To: {label}', { label })}
    </p>
  )
}

function Row({
  icon,
  children,
  action,
}: {
  icon: ReactNode
  children: ReactNode
  action: ReactNode
}) {
  return (
    <div className="flex items-center gap-3 p-3">
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
      <div className="flex shrink-0 items-center gap-1">{action}</div>
    </div>
  )
}

const Spinner = () => (
  <Loader2
    className="size-4 shrink-0 animate-spin text-secondary motion-reduce:animate-none"
    aria-hidden
  />
)

function Voice({
  view,
  act,
}: {
  view: Extract<PanelView, { kind: 'listening' | 'transcribing' }>
  act: Act
}) {
  const recording = view.kind === 'listening' && view.startedAt !== null

  return (
    <Row
      icon={
        recording ? (
          <span className="mx-0.5 size-2.5 shrink-0 rounded-full bg-status-danger" aria-hidden />
        ) : (
          <Spinner />
        )
      }
      action={
        <>
          {recording && (
            <Button size="sm" onClick={() => act({ kind: 'stop' })}>
              <Square className="size-3 fill-current" aria-hidden />
              {t('Review')}
            </Button>
          )}
          <IconButton
            size="sm"
            label={t('Discard')}
            icon={<X className="size-3.5" />}
            onClick={() => act({ kind: 'cancel' })}
          />
        </>
      }
    >
      <div className="flex items-baseline gap-2">
        <p role="status" className="truncate text-[13px] font-medium text-main">
          {view.kind === 'transcribing'
            ? t('Transcribing…')
            : recording
              ? t('Ask your question')
              : t('Opening the microphone…')}
        </p>
        {recording && <Elapsed since={view.startedAt!} />}
      </div>
      <DestinationLine label={view.destination} />
    </Row>
  )
}

function PreviewCard({ view, act }: { view: Preview; act: Act }) {
  const [text, setText] = useState(view.text)
  const field = useRef<HTMLTextAreaElement>(null)
  const { image } = view
  // One address per picture: each update of the view brings a new copy of the same bytes.
  const first = useMemo(() => image, []) // eslint-disable-line react-hooks/exhaustive-deps
  const picture = useRef<HTMLImageElement>(null)
  const focusedAt = useRef(0)

  useEffect(() => {
    const next = URL.createObjectURL(new Blob([first as BlobPart], { type: 'image/png' }))

    if (picture.current) picture.current.src = next
    field.current?.focus()

    return () => URL.revokeObjectURL(next)
  }, [first])

  const send = () => {
    if (!view.sending) act({ kind: 'send', text, revision: view.revision })
  }

  return (
    <form
      className="space-y-3 p-4"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <div>
        <h1 className="text-[14px] font-semibold text-main">{t('Check before sending')}</h1>
        <DestinationLine label={view.destination} />
      </div>
      <div className="flex h-44 items-center justify-center overflow-hidden rounded-lg border border-line-control/60 bg-surface-sunken">
        <img
          ref={picture}
          alt={t('Framed part of the screen')}
          className="max-h-full max-w-full object-contain"
        />
      </div>
      <label className="block">
        <span className="mb-1 block text-[12px] font-medium text-secondary">
          {t('Your question')}
        </span>
        <textarea
          ref={field}
          rows={3}
          value={text}
          maxLength={MAX_QUESTION_CHARS}
          readOnly={view.sending}
          placeholder={t('No speech was heard. Type the question.')}
          onChange={(event) => setText(event.target.value)}
          onFocus={() => {
            focusedAt.current = Date.now()
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
            event.preventDefault()
            if (!event.repeat && Date.now() - focusedAt.current >= SETTLE_MS) send()
          }}
          className="block w-full resize-none rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-[13px] text-main outline-none placeholder:text-tertiary focus-visible:ring-1 focus-visible:ring-line-focus"
        />
      </label>
      {view.problem && (
        <p role="alert" className="text-[12px] text-status-danger">
          {view.problem === 'destination_changed'
            ? t('Another conversation is open now. Check where it goes and send again.')
            : t('It was not sent. Check your connection and try again.')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={view.sending}
          onClick={() => act({ kind: 'cancel' })}
        >
          {t('Discard')}
        </Button>
        <Button type="submit" size="sm" disabled={view.sending}>
          {view.sending && <Spinner />}
          {view.sending ? t('Sending…') : t('Send')}
        </Button>
      </div>
    </form>
  )
}

function Notice({ view, act }: { view: Extract<PanelView, { kind: 'notice' }>; act: Act }) {
  const { notice } = view
  const sent = notice === 'sent'

  useEffect(() => {
    const timer = setTimeout(() => act({ kind: 'cancel' }), sent ? SENT_MS : NOTICE_MS)

    return () => clearTimeout(timer)
  }, [act, notice, sent])

  return (
    <Row
      icon={
        sent ? <Check className="size-4 shrink-0 text-status-success" aria-hidden /> : undefined
      }
      action={
        <IconButton
          size="sm"
          label={t('Close')}
          icon={<X className="size-3.5" />}
          onClick={() => act({ kind: 'cancel' })}
        />
      }
    >
      <p role="status" className="text-[13px] text-main">
        {noticeText(notice)}
      </p>
      {notice === 'permission' && (
        <Button size="sm" className="mt-2" onClick={() => act({ kind: 'allow' })}>
          {t('Allow screen recording')}
        </Button>
      )}
    </Row>
  )
}

/** The floating panel: listening, the preview that always comes before a send, and notices. */
export function AskPanel({ view, act }: { view: PanelView; act: Act }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) act({ kind: 'cancel' })
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [act])

  if (view.kind === 'preview') return <PreviewCard view={view} act={act} />
  if (view.kind === 'notice') return <Notice view={view} act={act} />

  return <Voice view={view} act={act} />
}
