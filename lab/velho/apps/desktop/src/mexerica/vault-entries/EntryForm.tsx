import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { vaultCard } from '../../views/settings/VaultDevices'
import { isVaultConfirmDeclined } from '../vault-confirm-contract'

import { ENTRY_FIELDS, errorText, fieldLabel, typeLabel } from './entryTypes'

import type { EntryForm as Form, EntrySaved, EntryType, EntryView, PickedFile } from './contract'

type Props = {
  type: EntryType
  /** The entry being edited, as opened: masked fields come without values. */
  editing?: EntryView
  onSaved: (id: string) => void
  onCancel: () => void
}

/**
 * Creating or editing one entry. A masked field is typed into a password box; on an edit it
 * starts empty, and left empty it keeps its saved value (main merges it). The alias is the name
 * a Bot sees, and the form says so.
 */
export function EntryForm({ type, editing, onSaved, onCancel }: Props) {
  const [title, setTitle] = useState(editing?.title ?? '')
  const [alias, setAlias] = useState(editing?.alias ?? '')
  const [values, setValues] = useState<Partial<Record<string, string>>>(editing?.shown ?? {})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<PickedFile | null>(null)

  async function pick() {
    setBusy(true)
    try {
      const chosen = await window.api.vaultEntryPickFile()

      if (chosen && 'refused' in chosen)
        setErrors((e) => ({
          ...e,
          file:
            chosen.refused === 'too_large'
              ? t('A document file holds at most 10 MiB.')
              : t('Use a PDF, JPEG or PNG.'),
        }))
      else if (chosen) {
        setFile(chosen)
        setErrors(({ file: _, ...rest }) => rest)
      }
    } catch (err) {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not save the item'), err)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    const fields: Form['fields'] = {}

    for (const spec of ENTRY_FIELDS[type]) {
      const value = values[spec.id] ?? ''

      fields[spec.id] = spec.masked && editing && value === '' ? null : value
    }
    setBusy(true)
    try {
      const result: EntrySaved = await window.api.vaultEntrySave(
        {
          type,
          title,
          ...(alias.trim() ? { alias } : {}),
          fields,
          ...(type === 'document' ? { file: file ? { token: file.token } : null } : {}),
        },
        editing ? { id: editing.id, revision: editing.revision, deviceIds: editing.deviceIds } : {},
      )

      if (result.ok) {
        toast.success(t('Saved {name}', { name: title.trim() }))
        onSaved(result.id)
      } else setErrors(Object.fromEntries(result.errors.map((e) => [e.field, errorText(e.code)])))
    } catch (err) {
      if (!isVaultConfirmDeclined(err))
        toast.apiError(t('Could not save the item'), err, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      setBusy(false)
    }
  }

  const field = (id: string, input: React.ReactNode, hint?: string) => (
    <label key={id} className="block">
      <span className="mb-1 block text-[12px] text-tertiary">{fieldLabel(id)}</span>
      {input}
      {hint && <span className="mt-1 block text-[12px] text-tertiary">{hint}</span>}
      {errors[id] && <span className="mt-1 block text-[12px] text-danger">{errors[id]}</span>}
    </label>
  )

  return (
    <form
      className={`${vaultCard} mb-3 space-y-3`}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <p className="text-[13px] font-medium text-main">
        {editing
          ? t('Edit {name}', { name: editing.title })
          : t('New {type}', { type: typeLabel(type) })}
      </p>
      {field(
        'title',
        <input
          className={inputClasses}
          value={title}
          maxLength={80}
          autoFocus
          onChange={(e) => setTitle(e.target.value)}
        />,
        t('Shown only on your devices.'),
      )}
      {type !== 'note' &&
        field(
          'alias',
          <input
            className={inputClasses}
            value={alias}
            maxLength={50}
            onChange={(e) => setAlias(e.target.value)}
          />,
          t('Optional. This name is shown to the Bot; leave out personal data.'),
        )}
      {type === 'document' && (
        // Not a label: it would name the button with the whole block.
        <div role="group" aria-label={fieldLabel('file')}>
          <span className="mb-1 block text-[12px] text-tertiary">{fieldLabel('file')}</span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void pick()}
            >
              {t('Choose a file…')}
            </Button>
            <span className="truncate text-[12.5px] text-main">
              {file?.name ?? editing?.file?.name ?? t('No file chosen')}
            </span>
          </div>
          <span className="mt-1 block text-[12px] text-tertiary">
            {t('A PDF, JPEG or PNG up to 10 MiB, encrypted on this device. Never sent to the AI.')}
          </span>
          {errors.file && <span className="mt-1 block text-[12px] text-danger">{errors.file}</span>}
        </div>
      )}
      {ENTRY_FIELDS[type].map((spec) => {
        const value = values[spec.id] ?? ''
        const set = (next: string) => setValues((v) => ({ ...v, [spec.id]: next }))
        const keep = spec.masked && editing?.masked.includes(spec.id)
        const placeholder = keep ? t('Leave empty to keep the saved value') : undefined
        const input =
          spec.kind === 'multiline' ? (
            <textarea
              className={`${inputClasses} h-24 py-2`}
              value={value}
              placeholder={placeholder}
              onChange={(e) => set(e.target.value)}
            />
          ) : (
            <input
              className={inputClasses}
              type={spec.kind === 'secret' ? 'password' : spec.kind === 'date' ? 'date' : 'text'}
              autoComplete={spec.kind === 'secret' ? 'new-password' : 'off'}
              value={value}
              placeholder={placeholder ?? (spec.kind === 'origin' ? 'https://' : undefined)}
              onChange={(e) => set(e.target.value)}
            />
          )

        return field(
          spec.id,
          input,
          spec.masked
            ? t('Hidden. Never sent to the AI.')
            : t('Shown to the Bot when you share this item.'),
        )
      })}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}
