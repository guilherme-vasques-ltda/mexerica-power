import { useLayoutEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { suggestionError } from './topic'

const MAX_DRAFT = 2000

export type Offer = {
  name: string
  note?: string
  request: string
  canConsult: boolean
  /** Set when the person writes the consultation; otherwise the Agent's own request goes as shown. */
  consultLimit?: number
  /** Answers the offer after a fresh check. False when it is no longer valid. */
  answer: (
    choice: 'stay' | 'consult' | 'switch',
    text: string,
    stillHere: () => boolean,
  ) => Promise<boolean>
}

export function SpecialistReview({
  offer,
  stillEnrolled,
  onReview,
  onSwitch,
  onDone,
}: {
  offer: Offer
  stillEnrolled: () => boolean
  onReview?: (open: boolean) => void
  onSwitch: (text: string) => void
  onDone: (choice?: 'stay' | 'consult' | 'switch') => void
}) {
  const [mode, setMode] = useState<'consult' | 'switch'>()
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const active = useRef(false)
  const busy = useRef(false)

  useLayoutEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])
  const { name, note, request, consultLimit } = offer
  const written = mode === 'switch' || consultLimit !== undefined
  const review = (next?: 'consult' | 'switch') => {
    setMode(next)
    setDraft(next === 'consult' && consultLimit ? request : '')
    onReview?.(Boolean(next))
  }
  const close = () => {
    if (!busy.current) review()
  }
  const stillHere = () => active.current && stillEnrolled()
  const complete = async (choice: 'stay' | 'consult' | 'switch') => {
    const text = draft.trim()

    if (!stillHere() || busy.current || (choice !== 'stay' && written && !text)) return
    setPending(true)
    busy.current = true
    try {
      const valid = await offer.answer(choice, text, stillHere)

      if (!stillHere()) return
      if (!valid) toast.error(t('This suggestion is no longer available.'))
      // Only the person's reviewed, plain text enters the destination composer.
      else if (choice === 'switch') onSwitch(text)
      review()
      onDone(valid ? choice : undefined)
    } catch (error) {
      if (stillHere())
        toast.apiError(t('Could not use this suggestion'), error, {
          safeDescription: suggestionError,
        })
    } finally {
      busy.current = false
      if (active.current) setPending(false)
    }
  }

  return (
    <aside className="my-3 flex flex-col gap-2 rounded-lg border-s-2 border-line-brand bg-surface-muted p-3">
      <p className="text-sm font-medium text-main">{t('Pass to {name}', { name })}</p>
      {note && (
        <p className="text-xs text-secondary" dir="auto">
          {note}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => void complete('stay')}>
          {t('Continue here')}
        </Button>
        {offer.canConsult && (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => review('consult')}
          >
            {t('Consult and return')}
          </Button>
        )}
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => review('switch')}>
          {t('Continue with {name}', { name })}
        </Button>
      </div>
      <Modal
        open={mode !== undefined}
        onClose={close}
        closeOnBackdrop={false}
        title={t('Pass to {name}', { name })}
      >
        <div className="flex flex-col gap-3 p-4">
          {!(mode === 'consult' && written) && (
            <blockquote
              dir="auto"
              className={
                mode === 'consult'
                  ? 'max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3 text-sm text-main'
                  : 'max-h-28 overflow-auto whitespace-pre-wrap break-words text-xs text-secondary'
              }
            >
              {request}
            </blockquote>
          )}
          {mode === 'switch' && (
            <Button
              size="xs"
              variant="secondary"
              className="self-start"
              disabled={pending || !!draft || request.length > MAX_DRAFT}
              onClick={() => setDraft(request)}
            >
              {t('Add to draft')}
            </Button>
          )}
          {written && (
            <label className="flex flex-col gap-1 text-sm text-main">
              {t('What should the other Agent know?')}
              <textarea
                dir="auto"
                rows={5}
                maxLength={mode === 'consult' ? consultLimit : MAX_DRAFT}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                disabled={pending}
                className="resize-y rounded-lg border border-line-control bg-surface-sunken p-2 focus:ring-1 focus:ring-line-focus"
              />
              <span className="text-xs text-secondary">
                {mode === 'consult'
                  ? t(
                      'Keep the request, needed facts and open questions. Only this text goes to the specialist.',
                    )
                  : t('Only this text is added to your draft. You decide when to send it.')}
              </span>
            </label>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={close}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={pending || (written && !draft.trim())}
              onClick={() => mode && void complete(mode)}
            >
              {mode === 'consult' ? t('Consult and return') : t('Open with draft')}
            </Button>
          </div>
        </div>
      </Modal>
    </aside>
  )
}
