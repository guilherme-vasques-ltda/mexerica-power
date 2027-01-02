import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { cardName } from './cardName'
import { ManagedModelPicker } from './ConnectAiParts'
import { ProviderLogo } from './logos/ProviderLogo'

import type { CardId } from './connectAiDraft'
import type { ReactNode } from 'react'

/** One provider's page in Add connection: its key, its saved key or, for Mexerica AI, a model. */
export function ProviderPage({
  selected,
  inFile = false,
  name,
  gateway,
  heading: Heading,
  saving,
  ready,
  models,
  managedModel,
  managed,
  savedKey,
  useSaved,
  notice,
  keyForm,
  chooseManaged,
  onUseSaved,
  onCancel,
  onAdopt,
  onManaged,
}: {
  selected: CardId
  /** The key goes to a file of this computer's agent, not to the credential store. */
  inFile?: boolean
  name: string
  /** The provider relays the conversation to other AIs with the person's key. */
  gateway: boolean
  heading: 'h1' | 'h2'
  saving: boolean
  /** Signed in, on a team, with this computer's connections read. */
  ready: boolean
  models: string[]
  managedModel: string
  managed: 'offered' | 'hidden'
  savedKey?: { instanceId: string }
  useSaved: boolean
  notice: ReactNode
  keyForm: ReactNode
  chooseManaged: (model: string) => void
  onUseSaved: (next: boolean) => void
  onCancel: () => void
  onAdopt: (instanceId: string) => void
  onManaged: () => void
}) {
  const title = cardName(selected)

  return (
    <>
      <div className="mb-1 flex items-center gap-3">
        <ProviderLogo id={selected} name={title} />
        <Heading className="text-[20px] font-semibold text-main">{title}</Heading>
      </div>
      <p className="mb-6 text-[13px] text-tertiary">
        {selected === 'mexerica'
          ? t('Mexerica AI needs no key: it uses your account.')
          : inFile
            ? t(
                'Paste this service’s access key. It is tested before it is saved, stays in a file on this computer and is never sent to Mexerica’s server.',
              )
            : t(
                'Paste this service’s access key. It is tested before it is saved and kept only in this computer’s secure credential store.',
              )}
      </p>
      {gateway && (
        <p className="mb-4 text-xs leading-5 text-secondary">
          {t('The conversation content goes to {name} using your key.', { name: title })}
        </p>
      )}
      {notice}
      {selected === 'mexerica' ? (
        managed === 'offered' && (
          <div className="max-w-xl space-y-4">
            {models.length > 0 && (
              <ManagedModelPicker
                models={models}
                model={managedModel}
                saving={saving}
                choose={chooseManaged}
              />
            )}
            <div className="flex justify-end">
              <Button
                size="sm"
                type="button"
                disabled={saving || !ready || !models.includes(managedModel)}
                onClick={onManaged}
              >
                {t('Connect Mexerica AI')}
              </Button>
            </div>
          </div>
        )
      ) : (
        <div className="max-w-xl space-y-4">
          {savedKey && (
            <label className="flex items-start gap-2 text-[13px] text-main">
              <Checkbox checked={useSaved} disabled={saving} onCheckedChange={onUseSaved} />
              <span>
                {t('Use the saved key')}
                <span className="block text-xs text-tertiary">
                  {t('A key for {name} is already saved on this computer.', { name })}
                </span>
              </span>
            </label>
          )}
          {savedKey && useSaved && (
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
                {t('Cancel')}
              </Button>
              <Button
                size="sm"
                type="button"
                disabled={saving || !ready}
                onClick={() => onAdopt(savedKey.instanceId)}
              >
                {t('Connect')}
              </Button>
            </div>
          )}
          {keyForm}
        </div>
      )}
    </>
  )
}
