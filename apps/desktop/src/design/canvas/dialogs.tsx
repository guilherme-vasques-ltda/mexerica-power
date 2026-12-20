import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { ModalBody, ModalFooter } from '../../mexerica/dialog/ModalLayout'

const FIELD =
  'w-full rounded-md border border-main bg-surface px-3 py-2 text-[13px] text-main outline-none focus:border-line-focus'

/** Ask the agent to change the selected screens: the request, in the user's words. Mount it to open it. */
export function AskAgentDialog({
  screens,
  mapName,
  onClose,
  onSend,
}: {
  mapName?: string
  screens: string[]
  onClose: () => void
  onSend: (request: string, send?: boolean) => void
}) {
  const [request, setRequest] = useState('')

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Ask Mexerica')}
      appearance="prompt"
      description={
        mapName ??
        (screens.length === 0
          ? t('Create a clickable prototype')
          : screens.length === 1
            ? t('Nuphos will change “{screen}” and update it here.', {
                screen: screens[0] ?? '',
              })
            : t('Nuphos will change {count} screens and update them here.', {
                count: screens.length,
              }))
      }
      footer={
        <ModalFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!request.trim()}
            onClick={() => onSend(request, false)}
          >
            {t('Add to chat')}
          </Button>
          <Button
            title={t('Send to Nuphos')}
            size="sm"
            disabled={!request.trim()}
            onClick={() => onSend(request, true)}
          >
            {t('New task')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <textarea
          autoFocus
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && request.trim())
              onSend(request, false)
          }}
          rows={4}
          placeholder={
            mapName
              ? t('Who handles each step of an order?')
              : t('Make the primary button larger and move the sign-up link under the form')
          }
          aria-label={t('Request')}
          className={`${FIELD} resize-none`}
        />
      </ModalBody>
    </Modal>
  )
}

/** Rename a page or a design. Mount it to open it. */
export function RenamePageDialog({
  name,
  title = t('Rename page'),
  onClose,
  onSave,
}: {
  name: string
  title?: string
  onClose: () => void
  onSave: (name: string) => void
}) {
  const [draft, setDraft] = useState(name)
  const save = () => {
    const next = draft.trim()

    if (next) onSave(next)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      appearance="prompt"
      width={400}
      footer={
        <ModalFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!draft.trim()} onClick={save}>
            {t('Rename')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <input
          autoFocus
          value={draft}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
          }}
          maxLength={100}
          aria-label={t('Name')}
          className={FIELD}
        />
      </ModalBody>
    </Modal>
  )
}
