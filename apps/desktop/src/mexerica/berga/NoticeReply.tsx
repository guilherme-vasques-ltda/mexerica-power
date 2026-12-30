import { Input } from '@base-ui/react/input'
import { MessageSquare } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { ruleSubject } from './brief-model'
import { BergaError } from './client'

import type { BriefWrite } from './brief-model'
import type { NoticeReply as Reply } from './contract'

type Proposal = Extract<Reply, { status: 'confirm' }>

export function NoticeReply({
  id,
  revision,
  write,
}: {
  id: string
  revision: string
  write: BriefWrite
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [proposal, setProposal] = useState<Proposal>()
  const input = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const fieldId = useId()
  const hintId = useId()
  const example = t('Try “Not now” or “I don’t want this”.')

  useEffect(() => {
    if (proposal) cancel.current?.focus()
    else if (editing) input.current?.focus()
    else if (returnFocus.current) opener.current?.focus()
  }, [editing, proposal])

  function close() {
    setProposal(undefined)
    setEditing(false)
    setText('')
  }

  function settle(accept: boolean) {
    if (!proposal) return
    write.mutate(
      { kind: 'confirmNoticeReply', id, token: proposal.token, accept },
      {
        onSuccess: close,
        onError: (error) => {
          if (error instanceof BergaError && error.status === 404) setProposal(undefined)
        },
      },
    )
  }

  if (proposal)
    return (
      <div className="flex flex-col items-start gap-1 px-2 py-1">
        <p className="text-secondary" role="status">
          {t('Stop showing optional notices about {subject}?', {
            subject: ruleSubject(proposal.subject),
          })}
        </p>
        <div className="flex flex-wrap gap-1">
          <Button size="xs" disabled={write.pending} onClick={() => settle(true)}>
            {t('Confirm')}
          </Button>
          <Button
            size="xs"
            variant="secondary"
            ref={cancel}
            disabled={write.pending}
            onClick={() => settle(false)}
          >
            {t('Cancel')}
          </Button>
        </div>
      </div>
    )

  if (!editing)
    return (
      <Button
        size="xs"
        variant="ghost"
        ref={opener}
        disabled={write.pending}
        onClick={() => {
          returnFocus.current = true
          setEditing(true)
        }}
      >
        <MessageSquare aria-hidden className="size-3 text-link" />
        {t('Reply')}
      </Button>
    )

  return (
    <form
      className="flex flex-col items-start gap-1 px-2 py-1"
      onSubmit={(event) => {
        event.preventDefault()
        if (write.pending || !text.trim()) return
        write.mutate(
          { kind: 'noticeReply', id, revision, text },
          {
            onSuccess: ({ noticeReply }) => {
              if (noticeReply?.status === 'confirm') setProposal(noticeReply)
              else if (noticeReply?.status === 'unclear') {
                toast.info(t('Reply not recognized'), example)
                input.current?.focus()
              }
            },
          },
        )
      }}
    >
      <label htmlFor={fieldId} className="text-secondary">
        {t('Write a reply to this notice')}
      </label>
      <Input
        ref={input}
        id={fieldId}
        aria-describedby={hintId}
        className={`${fieldClass} h-8`}
        value={text}
        maxLength={160}
        onChange={(event) => setText(event.target.value)}
        readOnly={write.pending}
      />
      <p className="text-secondary" id={hintId}>
        {example}
      </p>
      <div className="flex flex-wrap gap-1">
        <Button size="xs" type="submit" disabled={write.pending || !text.trim()}>
          {t('Send reply')}
        </Button>
        <Button
          size="xs"
          type="button"
          variant="secondary"
          disabled={write.pending}
          onClick={close}
        >
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}
