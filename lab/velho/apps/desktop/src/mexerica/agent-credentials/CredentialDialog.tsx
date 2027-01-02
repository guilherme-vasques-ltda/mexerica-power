import { useState } from 'react'

import { Modal } from '../../components/Modal.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Checkbox } from '../../components/ui/checkbox.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { inputClasses } from '../../views/settings/styles.ts'
import { Field } from '../../views/settings/shared.tsx'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout.tsx'

import { CREDENTIAL_METHODS } from '../../../shared/mexerica/agent-credentials.ts'

import type {
  CredentialInput,
  CredentialMeta,
  CredentialMethod,
} from '../../../shared/mexerica/agent-credentials.ts'

/** Adds a credential, or with `current` replaces its key and rules; the key is never shown back. */
export function CredentialDialog({
  current,
  onSave,
  onClose,
}: {
  current?: CredentialMeta
  onSave: (input: CredentialInput) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(current?.name ?? '')
  const [value, setValue] = useState('')
  const [origin, setOrigin] = useState(current?.origin ?? '')
  const [pathPrefix, setPathPrefix] = useState(current?.pathPrefix ?? '/')
  const [methods, setMethods] = useState<CredentialMethod[]>(current?.methods ?? ['GET'])
  const [kind, setKind] = useState<'bearer' | 'header'>(current?.delivery.kind ?? 'bearer')
  const [header, setHeader] = useState(
    current?.delivery.kind === 'header' ? current.delivery.name : '',
  )
  const [saving, setSaving] = useState(false)
  const ready =
    name.trim() &&
    origin.trim() &&
    methods.length > 0 &&
    (value.trim() || current) &&
    (kind === 'bearer' || header.trim())

  async function save() {
    if (!ready || saving) return
    setSaving(true)
    try {
      await onSave({
        name: name.trim(),
        origin: origin.trim(),
        methods,
        pathPrefix: pathPrefix.trim(),
        delivery: kind === 'bearer' ? { kind } : { kind, name: header.trim() },
        ...(value.trim() ? { value: value.trim() } : {}),
      })
      setValue('')
      onClose()
    } catch (error) {
      toast.apiError(t('Could not save the credential'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      closeOnBackdrop={false}
      title={current ? t('Replace key') : t('Add credential')}
      description={t('The key is saved on this computer and never shown again.')}
      width={520}
      footer={
        <ModalFooter>
          <Button variant="ghost" size="sm" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!ready || saving} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4">
        <Field label={t('Name')} hint={t('Capital letters, digits and _, such as BILLING_API.')}>
          <input
            className={inputClasses}
            value={name}
            disabled={Boolean(current)}
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setName(event.target.value.toUpperCase())}
          />
        </Field>
        <Field
          label={t('Key')}
          hint={current ? t('Leave empty to keep the saved key.') : undefined}
        >
          <input
            className={inputClasses}
            type="password"
            value={value}
            maxLength={4096}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
        <Field
          label={t('Address')}
          hint={t('Only this address receives the key, such as https://api.example.com.')}
        >
          <input
            className={inputClasses}
            value={origin}
            placeholder="https://api.example.com"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setOrigin(event.target.value)}
          />
        </Field>
        <Field label={t('Path')} hint={t('Only paths that start with this one are allowed.')}>
          <input
            className={inputClasses}
            value={pathPrefix}
            placeholder="/v1"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setPathPrefix(event.target.value)}
          />
        </Field>
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
            {t('Allowed methods')}
          </legend>
          {CREDENTIAL_METHODS.map((method) => (
            <label key={method} className="flex items-center gap-2 text-[13px] text-main">
              <Checkbox
                checked={methods.includes(method)}
                onCheckedChange={(checked) =>
                  setMethods(
                    CREDENTIAL_METHODS.filter((item) =>
                      item === method ? checked : methods.includes(item),
                    ),
                  )
                }
              />
              {method}
            </label>
          ))}
        </fieldset>
        <Field label={t('How the key is sent')}>
          <AppSelect
            ariaLabel={t('How the key is sent')}
            value={kind}
            onValueChange={(next) => setKind(next === 'header' ? 'header' : 'bearer')}
            options={[
              { value: 'bearer', label: 'Authorization: Bearer' },
              { value: 'header', label: t('Another header') },
            ]}
          />
        </Field>
        {kind === 'header' && (
          <Field label={t('Header name')}>
            <input
              className={inputClasses}
              value={header}
              placeholder="X-Api-Key"
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setHeader(event.target.value)}
            />
          </Field>
        )}
      </ModalBody>
    </Modal>
  )
}
