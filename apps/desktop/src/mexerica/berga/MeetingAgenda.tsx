import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { MEETING_AGENDA_LIMIT } from './brief-types'

import type { MeetingAgendaDraft } from './brief-types'
import type { AgendaEditor } from './useMeetingAgenda'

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
