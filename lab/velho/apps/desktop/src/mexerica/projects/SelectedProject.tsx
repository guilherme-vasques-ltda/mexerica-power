// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { accountLeft } from '../../app/accountStorage'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { ProjectError, project, request } from './client'
import { openProjectConversation } from './project-page'
import { refreshProjects } from './queries'
import { SELECTION_LIMITS as limit } from './selected-project'

import type { Message } from '../../components/agent/panel/model'
import type { QuoteSelectionTarget } from '../chat-quote/contract'
import type { SelectedExcerpt, SelectedProjectDraft } from './selected-project'
import type { ReactNode } from 'react'

type Source = Pick<Message, 'id' | 'parts'>
type Piece = SelectedExcerpt & { id: string; source: string }

function textOf(message: Source | undefined) {
  return JSON.stringify(message?.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])))
}

export function SelectedProject({
  teamId,
  userId,
  sessionId,
  messages,
  onReturn,
  children,
}: {
  teamId: string
  userId: string
  sessionId: string
  messages: readonly Source[]
  onReturn: () => void
  children: (collect: (quote: QuoteSelectionTarget) => void, reviewing: boolean) => ReactNode
}) {
  const [selections, setSelections] = useState<Piece[]>([])
  const [name, setName] = useState('')
  const [objective, setObjective] = useState('')
  const [reviewing, review] = useState(false)
  const [busy, setBusy] = useState(false)
  const [locked, lock] = useState(false)
  const pending = useRef<SelectedProjectDraft | undefined>(undefined)
  const writing = useRef(false)
  const open = useRef(false)

  useEffect(() => {
    open.current = true

    return () => {
      open.current = false
    }
  }, [])

  const unchanged = selections.every(
    (piece) => textOf(messages.find(({ id }) => id === piece.messageId)) === piece.source,
  )
  const valid =
    unchanged &&
    name.trim() &&
    objective.trim() &&
    selections.length > 0 &&
    selections.every(
      ({ decision }) => !!decision.trim() && decision.trim().length <= limit.decision,
    )

  function collect(quote: QuoteSelectionTarget) {
    if (accountLeft()) return
    if (locked) {
      review(true)

      return
    }
    const source = textOf(messages.find(({ id }) => id === quote.messageId))

    if (!source) return
    const excerpt = quote.text.trim()

    if (!excerpt) return
    const piece = {
      id: crypto.randomUUID(),
      messageId: quote.messageId,
      excerpt,
      decision: excerpt,
      source,
    }

    setSelections((current) => {
      if (
        current.length >= limit.excerpts ||
        current.some(
          ({ messageId, excerpt: prior }) => messageId === quote.messageId && prior === excerpt,
        )
      )
        return current

      return [...current, piece]
    })
    review(true)
  }

  function cancel() {
    setSelections([])
    setName('')
    setObjective('')
    pending.current = undefined
    lock(false)
    review(false)
    onReturn()
  }

  function close() {
    if (locked) {
      review(false)
      onReturn()
    } else cancel()
  }

  async function create() {
    if (!valid || writing.current || accountLeft()) return
    const draft = pending.current ?? {
      attemptId: crypto.randomUUID(),
      sessionId,
      name,
      objective,
      selections: selections.map(({ messageId, excerpt, decision }) => ({
        messageId,
        excerpt,
        decision,
      })),
    }

    pending.current = draft
    writing.current = true
    lock(true)
    setBusy(true)
    try {
      const saved = project(await request(teamId, { kind: 'createSelectedProject', draft }))

      if (!open.current || accountLeft()) return
      await refreshProjects(teamId, userId)
      if (!open.current || accountLeft()) return
      cancel()
      openProjectConversation(teamId, saved.id)
    } catch (error) {
      if (!open.current || accountLeft()) return
      const denied = error instanceof ProjectError && [401, 403, 404].includes(error.status)

      if (denied) cancel()
      else if (
        error instanceof ProjectError &&
        error.status >= 400 &&
        error.status < 500 &&
        ![408, 425, 429].includes(error.status)
      ) {
        pending.current = undefined
        lock(false)
      }
      toast.apiError(t('Could not save'), error, {
        fallback: denied
          ? t('Selection unavailable. Select the original again.')
          : t('Check your connection and try again.'),
      })
    } finally {
      writing.current = false
      if (open.current) setBusy(false)
    }
  }

  return (
    <>
      {children(collect, reviewing)}
      {!reviewing && selections.length > 0 && (
        <div className="sticky bottom-3 z-10 mx-auto w-fit rounded-lg border border-line-control bg-surface-raised p-1">
          <Button size="sm" variant="secondary" onClick={() => review(true)}>
            {t('Review')}
          </Button>
        </div>
      )}
      {reviewing && (
        <Modal open title={t('Create project')} width={580} onClose={busy ? undefined : close}>
          <div className="flex max-h-[72vh] flex-col gap-3 overflow-auto p-4 text-sm">
            <p>
              {t('Project')} · {t('Only me')}
            </p>
            <label className="grid gap-1">
              {t('Project name')}
              <input
                className={fieldClass}
                value={name}
                maxLength={limit.name}
                disabled={locked}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="grid gap-1">
              {t('Description')}
              <textarea
                className={fieldClass + ' min-h-16'}
                value={objective}
                maxLength={limit.objective}
                disabled={locked}
                onChange={(event) => setObjective(event.target.value)}
              />
            </label>
            {selections.map((piece) => (
              <div key={piece.id} className="grid gap-1.5 rounded-lg bg-surface-sunken p-2">
                <blockquote className="whitespace-pre-wrap text-secondary">
                  {piece.excerpt}
                </blockquote>
                <label className="grid gap-1">
                  {t('Decision')}
                  <textarea
                    className={fieldClass + ' min-h-16'}
                    value={piece.decision}
                    disabled={locked}
                    onChange={(event) => {
                      const decision = event.target.value

                      setSelections((prior) =>
                        prior.map((row) => (row.id === piece.id ? { ...row, decision } : row)),
                      )
                    }}
                  />
                </label>
                <Button
                  size="xs"
                  variant="ghost"
                  className="justify-self-start"
                  disabled={locked}
                  onClick={() =>
                    setSelections((prior) => prior.filter(({ id }) => id !== piece.id))
                  }
                >
                  {t('Remove')}
                </Button>
              </div>
            ))}
            {!unchanged && (
              <p role="status">{t('Selection unavailable. Select the original again.')}</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={close}>
                {locked ? t('Close') : t('Cancel')}
              </Button>
              <Button
                variant="secondary"
                disabled={locked || selections.length >= limit.excerpts}
                onClick={() => {
                  review(false)
                  onReturn()
                }}
              >
                {t('Add another')}
              </Button>
              <Button disabled={!valid || busy} onClick={() => void create()}>
                {busy ? t('Creating…') : locked ? t('Try again') : t('Create project')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
