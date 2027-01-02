// "View change": the whole difference of one file.
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ModalBody } from '../../dialog/ModalLayout'

import { diffRows, SHOWN_ROWS } from './diff'

const SIGN = { same: ' ', add: '+', del: '-', gap: ' ' }

export function ChangeModal({
  file,
  onClose,
}: {
  file: { key: string; before: string | null; after: string | null }
  onClose: () => void
}) {
  const [whole, setWhole] = useState(false)
  const { rows, added, removed } = diffRows(file.before, file.after)
  const shown = whole ? rows : rows.slice(0, SHOWN_ROWS)

  return (
    <Modal
      open
      onClose={onClose}
      title={file.key}
      description={t('Removed: {removed} · Added: {added}', { removed, added })}
      width={720}
    >
      <ModalBody className="space-y-2">
        <pre className="project-writes-diff" dir="ltr">
          {shown.map((row, index) => (
            <span key={index} className={row.kind}>
              {SIGN[row.kind]} {row.text}
            </span>
          ))}
        </pre>
        {rows.length > SHOWN_ROWS && !whole && (
          <Button size="sm" variant="secondary" onClick={() => setWhole(true)}>
            {t('Show all')}
          </Button>
        )}
      </ModalBody>
    </Modal>
  )
}
