import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'

/** A short name to type, with quick picks; an empty name is allowed only when `optional`. */
export function NameDialog({
  title,
  description,
  label,
  initial,
  maxLength,
  suggestions = [],
  optional = false,
  busy,
  onSave,
  onClose,
}: {
  title: string
  description?: string
  label: string
  initial: string
  maxLength: number
  suggestions?: string[]
  optional?: boolean
  busy: boolean
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const ready = optional || name.trim() !== ''

  return (
    <Modal
      open
      title={title}
      description={description}
      appearance="prompt"
      onClose={busy ? undefined : onClose}
    >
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
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((suggestion) => (
              <Button
                key={suggestion}
                type="button"
                size="xs"
                variant="secondary"
                onClick={() => setName(suggestion)}
              >
                {suggestion}
              </Button>
            ))}
          </div>
        )}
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
