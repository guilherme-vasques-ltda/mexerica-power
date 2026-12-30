import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { MEETING_AGENDA_LIMIT } from './brief-types'
import { updateMeetingAgenda } from './client-brief'
import { bergaKeys } from './queries'

import type { BriefScope } from './brief-model'
import type { MeetingAgendaChange, MeetingAgendaDraft, MeetingAgendaOffer } from './brief-types'

export function useMeetingAgenda({ teamId, userId }: BriefScope) {
  const scope = JSON.stringify([teamId, userId])
  const [editor, setEditor] = useState<{ scope: string; draft: MeetingAgendaDraft }>()
  const mutation = useMutation(
    {
      mutationFn: (change: MeetingAgendaChange) => updateMeetingAgenda(teamId, change),
      onSuccess: (draft, change) => {
        setEditor(change.intent !== 'save' || draft.conflict ? { scope, draft } : undefined)
      },
      onError: (error, change) =>
        toast.apiError(
          change.intent === 'save' ? t('Could not save') : t('Could not load your notices.'),
          error,
          { fallback: t('Check your connection and try again.') },
        ),
      onSettled: () =>
        void queryClient.invalidateQueries({ queryKey: bergaKeys.brief(teamId, userId) }),
    },
    queryClient,
  )

  return {
    draft: editor?.scope === scope ? editor.draft : undefined,
    pending: mutation.isPending,
    open: ({ id, ready }: MeetingAgendaOffer) =>
      mutation.mutate({ id, intent: ready ? 'open' : 'prepare' }),
    save: (id: string, revision: number, body: string) =>
      mutation.mutate({ id, intent: 'save', revision, body }),
    close: () => setEditor(undefined),
  }
}

export type AgendaEditor = ReturnType<typeof useMeetingAgenda>

export function MeetingAgendaEditor({
  draft,
  pending,
  save,
  close,
}: AgendaEditor & { draft: MeetingAgendaDraft }) {
  const [body, setBody] = useState(draft.body)
  const [discard, setDiscard] = useState(false)
  const dirty = body !== draft.body
  const tryClose = () => (dirty ? setDiscard(true) : close())

  return (
    <>
      <Modal
        open
        title={draft.title}
        onClose={pending ? undefined : tryClose}
        closeOnBackdrop={false}
        footer={
          <ModalFooter>
            <Button variant="secondary" onClick={tryClose} disabled={pending}>
              {t('Close')}
            </Button>
            <Button
              onClick={() => save(draft.id, draft.revision, body)}
              disabled={!dirty || pending}
            >
              {t('Save')}
            </Button>
          </ModalFooter>
        }
      >
        <ModalBody className="flex flex-col gap-3">
          <p className="text-secondary">{draft.estimate}</p>
          {draft.conflict && (
            <div role="status" className="space-y-2 text-secondary">
              <p>{draft.conflict}</p>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{draft.body}</p>
            </div>
          )}
          <textarea
            aria-label={draft.title}
            className="min-h-40 w-full rounded-md border border-line-control bg-surface-sheet p-3 text-start text-primary focus-visible:ring-1 focus-visible:ring-line-focus"
            disabled={pending}
            maxLength={MEETING_AGENDA_LIMIT}
            onChange={(event) => setBody(event.target.value)}
            value={body}
          />
        </ModalBody>
      </Modal>
      <ConfirmDialog
        open={discard}
        title={t('Discard changes?')}
        description={null}
        confirmLabel={t('Discard')}
        destructive
        onConfirm={close}
        onClose={() => setDiscard(false)}
      />
    </>
  )
}
