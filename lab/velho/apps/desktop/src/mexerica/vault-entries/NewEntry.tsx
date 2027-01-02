import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { RangeSwitch } from '../../components/ui/range-switch'
import { t } from '../../i18n'
import { VaultItemForm } from '../../views/settings/VaultItems'
import { ModalBody } from '../dialog/ModalLayout'

import { CATEGORY_ICON, categoryHint, categoryLabel } from './categories'
import { EntryForm } from './EntryForm'

import type { VaultDevice } from '../../types/vault'
import type { Category } from './categories'
import type { EntryType } from './contract'

/** Asks what kind of information goes in, before any field. */
export function CategoryPicker({
  open,
  categories,
  onPick,
  onClose,
}: {
  open: boolean
  categories: readonly Category[]
  onPick: (category: Category) => void
  onClose: () => void
}) {
  return (
    <Modal open={open} onClose={onClose} title={t('What do you want to save?')} width={440}>
      <ModalBody>
        <ul className="-mx-2 pb-2">
          {categories.map((category) => {
            const Icon = CATEGORY_ICON[category]

            return (
              <li key={category}>
                <button
                  type="button"
                  onClick={() => onPick(category)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-action-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-main">
                      {categoryLabel(category)}
                    </span>
                    <span className="block text-[12px] text-tertiary">
                      {categoryHint(category)}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-tertiary rtl:rotate-180"
                  />
                </button>
              </li>
            )
          })}
        </ul>
      </ModalBody>
    </Modal>
  )
}

const TYPE_OF: Record<Exclude<Category, 'password' | 'key'>, EntryType> = {
  document: 'document',
  personal: 'identity',
  note: 'note',
}

/** The form of a new entry. Passwords and keys come in two kinds, picked above the fields. */
export function NewEntry({
  category,
  entries,
  onSaved,
  onItemSaved,
  onCancel,
  ...vault
}: {
  category: Category
  /** Whether this server keeps typed entries; without them only a named key can be saved. */
  entries: boolean
  userId: string
  thisDeviceId: string
  devices: VaultDevice[]
  onSaved: (id: string) => void
  onItemSaved: (name: string) => void
  onCancel: () => void
}) {
  const [password, setPassword] = useState<'site' | 'login'>('site')
  const [key, setKey] = useState<'agents' | 'programs'>(entries ? 'agents' : 'programs')

  if (category === 'password')
    return (
      <>
        <div className="mb-2 flex">
          <RangeSwitch
            label={t('Password')}
            value={password}
            onChange={setPassword}
            options={[
              { value: 'site', label: t('Website') },
              { value: 'login', label: t('App or device') },
            ]}
          />
        </div>
        <EntryForm type={password} onSaved={onSaved} onCancel={onCancel} />
      </>
    )
  if (category === 'key')
    return (
      <>
        {entries && (
          <div className="mb-2 flex">
            <RangeSwitch
              label={t('API key')}
              value={key}
              onChange={setKey}
              options={[
                { value: 'agents', label: t('For your Bots') },
                { value: 'programs', label: t('For programs and the terminal') },
              ]}
            />
          </div>
        )}
        {key === 'agents' ? (
          <EntryForm type="api_key" onSaved={onSaved} onCancel={onCancel} />
        ) : (
          <VaultItemForm {...vault} onSaved={onItemSaved} onCancel={onCancel} />
        )}
      </>
    )

  return <EntryForm type={TYPE_OF[category]} onSaved={onSaved} onCancel={onCancel} />
}
