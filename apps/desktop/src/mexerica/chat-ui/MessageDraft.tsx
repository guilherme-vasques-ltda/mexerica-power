import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import type { MessageDraftBlock } from '@mexerica/chat-ui'

function Field({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-tertiary">{label}</dt>
      <dd dir="auto" className="min-w-0 break-words text-main">
        {value}
      </dd>
    </>
  )
}

/** message-draft@1 (MEP-1742): a text ready to be sent by the person. It only copies, and every field is text. */
export function MessageDraft({ block }: { block: MessageDraftBlock }) {
  const { to, subject, body } = block.props
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body)
      setCopied(true)
      announce(t('Copied'))
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t('Copy failed'))
    }
  }

  return (
    <section
      aria-label={t('Text ready to send')}
      data-ui-block="message-draft"
      className="my-2 rounded-xl border border-line-control bg-surface-muted p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-medium text-main">{t('Text ready to send')}</h3>
        <Button variant="secondary" size="sm" onClick={() => void copy()}>
          {copied ? (
            <Check aria-hidden className="size-3.5 text-status-success" strokeWidth={2} />
          ) : (
            <Copy aria-hidden className="size-3.5" strokeWidth={2} />
          )}
          {copied ? t('Copied') : t('Copy')}
        </Button>
      </div>
      {(to ?? subject) && (
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
          {to && <Field label={t('To|email')} value={to} />}
          {subject && <Field label={t('Subject|email')} value={subject} />}
        </dl>
      )}
      <p dir="auto" className="mt-3 whitespace-pre-wrap break-words text-[13px] text-main">
        {body}
      </p>
      <p className="mt-3 text-[12px] text-tertiary">
        {t('The button copies only the message. Nothing is sent.')}
      </p>
    </section>
  )
}
