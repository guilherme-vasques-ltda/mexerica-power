import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight, Loader2 } from 'lucide-react'
import { useId, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { keepsBotData } from '../bot-data/available'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'
import { size } from '../files/labels'

import { typedName } from '../../../shared/mexerica/bot-deletion'
import { useBotDeletionPreview, useConfirmBotDeletion } from './useBotDeletions'

import type { BotDeletionPreview } from '../../../shared/mexerica/bot-deletion'

function refusal(error: unknown): string {
  switch (parseAtlasError(error).code) {
    case 'bot_name_mismatch':
      return t('The name doesn’t match this Bot.')
    case 'bot_working':
      return t('This Bot is still working. Try again when it stops.')
    case 'bot_changed':
    case 'not_found':
      return t('This Bot changed. Close this window and open it again.')
    case undefined:
    default:
      return t('Could not delete the Bot. Try again.')
  }
}

type Line = [label: string, value?: string | number]

function Lines({ title, lines }: { title: string; lines: Line[] }) {
  return (
    <section aria-label={title}>
      <h3 className="text-[13px] font-semibold text-main">{title}</h3>
      <ul className="mt-1 space-y-0.5 text-[12.5px] text-secondary">
        {lines.map(([label, value]) => (
          <li key={label} className="flex justify-between gap-4">
            <span className="min-w-0">{label}</span>
            {value !== undefined && <span className="shrink-0 tabular-nums">{value}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

const stored = ({ count, bytes }: BotDeletionPreview['files']) =>
  count > 0 ? `${String(count)} · ${size(bytes)}` : 0

function deletedLines(preview: BotDeletionPreview) {
  const { files, documents, messages, topics, triggers, whatsapp } = preview
  const lines: Line[] = [[t('Files'), stored(files)]]

  if (documents.count > 0) lines.push([t('The Bot’s documents'), stored(documents)])
  lines.push([t('Messages'), messages])

  if (topics > 0) lines.push([t('Topics'), topics])
  if (triggers > 0) lines.push([t('Triggers'), triggers])
  if (whatsapp) lines.push([t('WhatsApp number')])
  lines.push([t('The Bot’s settings and permissions')])

  return lines
}

function keptLines({ keepsTasks, keepsGroups, keepsDocuments }: BotDeletionPreview) {
  const lines: Line[] = []

  if (keepsTasks > 0) lines.push([t('Tasks'), keepsTasks])
  if (keepsGroups > 0) lines.push([t('Channels'), keepsGroups])
  if (keepsDocuments > 0) lines.push([t('Personal documents it could open'), keepsDocuments])
  if (keepsBotData()) lines.push([`${t('Local databases')} · ${t('This computer')}`])
  lines.push([t('Files shared with channels or the team')])

  return lines
}

/** What goes, what stays, and the Bot's name typed before anything is deleted. */
export function DeleteBotDialog({
  teamId,
  userId,
  sessionId,
  title,
  onClose,
}: {
  teamId: string
  userId: string
  sessionId: string
  title: string
  onClose: () => void
}) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const { data: preview, isFetching, isError, refetch } = useBotDeletionPreview(teamId, sessionId)
  const confirm = useConfirmBotDeletion(teamId, userId, sessionId)
  const ready =
    preview && !preview.busy && !confirm.isPending && typedName(typed) === typedName(preview.name)

  return (
    <Modal
      open
      title={t('Delete {name}?', { name: preview?.name ?? title })}
      width={520}
      closeOnBackdrop={false}
      onClose={confirm.isPending ? undefined : onClose}
      footer={
        <ModalFooter>
          <Button variant="ghost" size="sm" disabled={confirm.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form={id} variant="destructive" size="sm" disabled={!ready}>
            {confirm.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirm.isPending ? t('Deleting…') : t('Delete for good')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        {preview ? (
          <form
            id={id}
            className="space-y-2.5 pb-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (ready) confirm.mutate(typed, { onSuccess: onClose })
            }}
          >
            <p className="text-main">
              {t('The conversation, files and settings are deleted for good. There is no undo.')}
            </p>
            <p className="text-secondary">{t('Tasks, channels and shared files stay.')}</p>
            <Collapsible.Root>
              <Collapsible.Trigger className="group flex items-center gap-1 text-[12.5px] text-tertiary hover:text-secondary">
                <ChevronRight
                  aria-hidden
                  className="h-3.5 w-3.5 shrink-0 transition-transform group-data-[panel-open]:rotate-90 motion-reduce:transition-none rtl:-scale-x-100 rtl:group-data-[panel-open]:-rotate-90"
                />
                {t('View details')}
              </Collapsible.Trigger>
              <Collapsible.Panel className="t-acc-collapsible">
                <div className="space-y-2.5 pt-2">
                  <Lines title={t('Will be deleted')} lines={deletedLines(preview)} />
                  <Lines title={t('Will stay')} lines={keptLines(preview)} />
                  {preview.files.onComputer + preview.documents.onComputer > 0 && (
                    <p className="text-[12.5px] text-secondary">
                      {t('Files kept on your computer are deleted when it is on.')}
                    </p>
                  )}
                  {preview.files.count + preview.documents.count > 0 && (
                    <p className="text-[12.5px] text-secondary">
                      {t(
                        'If these files are in a bucket of your own, older versions and copies left there stay with whoever owns that bucket.',
                      )}
                    </p>
                  )}
                </div>
              </Collapsible.Panel>
            </Collapsible.Root>
            {preview.busy ? (
              <div className="flex flex-wrap items-center gap-2" role="status">
                <span>{t('This Bot is still working. Try again when it stops.')}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                >
                  {t('Try again')}
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="block select-text text-main" htmlFor={`${id}-name`}>
                  {t('Type {word} to confirm.', { word: preview.name })}
                </label>
                <input
                  id={`${id}-name`}
                  className={`${fieldClass} h-9`}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={confirm.isPending}
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                />
              </div>
            )}
            {confirm.isError && (
              <p role="alert" className="text-error">
                {refusal(confirm.error)}
              </p>
            )}
          </form>
        ) : isError && !isFetching ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <span>{t('Couldn’t load what would be deleted.')}</span>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : (
          <p role="status" className="text-tertiary">
            {t('Loading…')}
          </p>
        )}
      </ModalBody>
    </Modal>
  )
}
