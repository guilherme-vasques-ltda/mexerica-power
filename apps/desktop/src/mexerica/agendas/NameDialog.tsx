import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

/** A short name to type; an empty name is not allowed. */
export function NameDialog({
  title,
  label,
  initial,
  maxLength,
  busy,
  onSave,
  onClose,
}: {
  title: string
  label: string
  initial: string
  maxLength: number
  busy: boolean
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const ready = name.trim() !== ''

  return (
    <Modal open title={title} appearance="prompt" onClose={busy ? undefined : onClose}>
      <form
        className="space-y-3 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (ready && !busy) onSave(name.trim())
        }}
      >
        <label className="block text-sm text-main">
          <span className="mb-1.5 block">{label}</span>
          <InputGroup>
            <InputGroupInput
              maxLength={maxLength}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </InputGroup>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={!ready || busy}>
            {t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
