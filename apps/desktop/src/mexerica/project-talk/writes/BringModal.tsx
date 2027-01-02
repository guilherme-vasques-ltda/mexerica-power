// "Bring into my folder": a separate act, after the yes. What the person has not saved stays.
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'

import { ChangeModal } from './ChangeModal'
import { diffRows } from './diff'
import { FileRow } from './FileRow'
import { warningNote } from './notes'

import type { BringFile, BringList, BringRefusal } from '../../../../shared/mexerica/project-writes'

const refusalNote = (refusal: BringRefusal) => {
  if (refusal === 'unsaved')
    return t('You have unsaved changes in this file, so it is not replaced')
  if (refusal === 'changed')
    return t('This file changed in your folder later, so it is not replaced')
  if (refusal === 'swapped') return t('This file changed after your yes, so it is not used')

  return t('This file cannot be replaced safely')
}

export function BringModal({
  list,
  busy,
  onBring,
  onClose,
}: {
  list: BringList
  busy: boolean
  onBring: (chosen: BringFile[]) => void
  onClose: () => void
}) {
  const [unticked, setUnticked] = useState(
    () =>
      new Set(
        list.files
          .filter((one) => one.warnings.length || diffRows(one.before, one.after).large)
          .map((one) => one.key),
      ),
  )
  const [viewing, setViewing] = useState<BringFile | null>(null)
  const chosen = list.files.filter((one) => !one.refusal && !unticked.has(one.key))
  const folders = [...new Set(list.files.map((one) => one.key.split('/')[0]))]
    .map((repo) => list.folders[repo])
    .filter(Boolean)
    .join(', ')

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Bring into my folder')}
      description={<bdi>{folders}</bdi>}
      width={560}
      footer={
        <ModalFooter>
          <Button size="sm" variant="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={busy || !chosen.length} onClick={() => onBring(chosen)}>
            {chosen.length === 0
              ? t('Bring into my folder')
              : chosen.length === 1
                ? t('Bring 1 file')
                : t('Bring {n} files', { n: chosen.length })}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <ul className="project-writes-list">
          {list.files.map((file) => (
            <FileRow
              key={file.key}
              name={file.key}
              checked={!file.refusal && !unticked.has(file.key)}
              onChecked={
                file.refusal
                  ? undefined
                  : (on) =>
                      setUnticked((held) => {
                        const next = new Set(held)

                        if (on) next.delete(file.key)
                        else next.add(file.key)

                        return next
                      })
              }
              note={
                file.refusal
                  ? refusalNote(file.refusal)
                  : warningNote(file.warnings, diffRows(file.before, file.after).large)
              }
              onView={() => setViewing(file)}
            />
          ))}
        </ul>
        <p className="project-writes-sub">
          {t(
            'The files go into your folder without being kept in its history. Check them before you keep or undo them.',
          )}
        </p>
      </ModalBody>
      {viewing && <ChangeModal file={viewing} onClose={() => setViewing(null)} />}
    </Modal>
  )
}
