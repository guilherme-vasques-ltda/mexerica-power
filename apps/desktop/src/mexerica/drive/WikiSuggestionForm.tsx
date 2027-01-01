import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalFooter } from '../dialog/ModalLayout'
import { dropUnsavedText, readUnsavedText } from '../unsaved-text/kept.ts'
import { useKeepsUnsaved } from '../unsaved-text/useKeepsUnsaved.ts'

import { decideWikiSuggestion, suggestWiki } from './client'

import type { WikiSuggestion } from './contract'

type Kept = { requestId: string; title: string; text: string }
type Props = {
  teamId: string
  existing?: WikiSuggestion
  onBack: () => void
  onSaved: () => void
}

export function WikiSuggestionForm({ teamId, existing, onBack: leave, onSaved }: Props) {
  const key = JSON.stringify(['suggestion', teamId, existing?.id ?? null])
  const [kept] = useState(() => readUnsavedText(key) as Kept | undefined)
  const [requestId] = useState(() => kept?.requestId ?? crypto.randomUUID())
  const [title, setTitle] = useState(kept?.title ?? existing?.title ?? '')
  const [text, setText] = useState(kept?.text ?? existing?.text ?? '')
  const changed = title !== (existing?.title ?? '') || text !== (existing?.text ?? '')

  useKeepsUnsaved(key, changed ? { requestId, title, text } : null)
  const onBack = () => {
    dropUnsavedText(key)
    leave()
  }
  const [preview, setPreview] = useState(false)
  const form = useId()
  const saving = useRef(false)
  const draft = { title: title.trim(), text: text.trim() }
  const save = useMutation(
    {
      mutationFn: (action: 'submit' | 'decline') => {
        if (!existing) return suggestWiki(teamId, requestId, draft)

        return decideWikiSuggestion(
          teamId,
          existing.id,
          action === 'decline' ? { action: 'decline' } : { action: 'publish', ...draft },
        )
      },
      onSuccess: () => {
        dropUnsavedText(key)
        onSaved()
      },
      onError: (error) =>
        toast.apiError(t('Could not save'), error, {
          fallback: t('Check your connection and try again.'),
        }),
      onSettled: () => {
        saving.current = false
      },
    },
    queryClient,
  )
  const commit = (action: 'submit' | 'decline') => {
    if (saving.current) return
    saving.current = true
    save.mutate(action)
  }

  return (
    <Modal
      open
      title={preview ? t('Preview') : existing ? t('Review') : t('Suggest guidance')}
      onClose={() => {
        if (!saving.current) onBack()
      }}
      closeOnBackdrop={false}
      scrollResetKey={String(preview)}
      width={540}
      footer={
        <ModalFooter>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => (preview ? setPreview(false) : onBack())}
            >
              {preview ? t('Back') : t('Cancel')}
            </Button>
            {existing && !preview && (
              <Button
                variant="secondary"
                disabled={save.isPending}
                onClick={() => commit('decline')}
              >
                {t('Decline')}
              </Button>
            )}
            <Button
              type="submit"
              form={form}
              disabled={!draft.title || !draft.text || save.isPending}
            >
              {preview ? (existing ? t('Publish to Wiki') : t('Send for review')) : t('Preview')}
            </Button>
          </div>
        </ModalFooter>
      }
    >
      <form
        id={form}
        className="space-y-4 px-5 py-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault()
          if (!draft.title || !draft.text || saving.current) return
          if (!preview) setPreview(true)
          else commit('submit')
        }}
      >
        <p className="text-secondary">
          {existing
            ? t('The team will see only the approved title and text.')
            : t('Write a new note and leave out details shared in confidence.')}
        </p>
        {preview ? (
          <div>
            <p className="break-words font-semibold">{draft.title}</p>
            <p className="mt-2 whitespace-pre-wrap break-words">{draft.text}</p>
          </div>
        ) : (
          <>
            <label className="block space-y-1.5">
              <span>{t('Title')}</span>
              <input
                className={`h-9 ${fieldClass}`}
                maxLength={120}
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
              />
            </label>
            <label className="block space-y-1.5">
              <span>{t('Text')}</span>
              <textarea
                className={`min-h-[120px] py-2 ${fieldClass}`}
                maxLength={1200}
                value={text}
                onChange={(event) => setText(event.currentTarget.value)}
              />
            </label>
          </>
        )}
      </form>
    </Modal>
  )
}
