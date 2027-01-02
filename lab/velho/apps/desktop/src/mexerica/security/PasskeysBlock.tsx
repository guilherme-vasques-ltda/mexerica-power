import { UserRoundKey } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { formatDate } from '../../views/members/memberRows'
import { PASSKEYS_ENABLED } from '../availability'
import { hasComputer } from '../computer/here'

import { RowMenu, SecurityBlock, SecurityRow } from './SecurityList'

import type { MfaStatus } from '../../types'

export type Passkey = NonNullable<MfaStatus['passkeys']>[number]

/** Passkeys answer the second step, so they come with two-step verification. */
export function PasskeysBlock({
  passkeys,
  enabled,
  busy,
  onAdd,
  onRemove,
}: {
  passkeys: Passkey[]
  enabled: boolean
  busy: boolean
  onAdd: () => void
  onRemove: (passkey: Passkey) => void
}) {
  // Adding one takes the Desktop's local return; removing works anywhere.
  const canAdd = enabled && PASSKEYS_ENABLED && hasComputer()
  const addButton = (
    <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={onAdd}>
      {busy ? t('Waiting for the browser…') : t('Add a passkey')}
    </Button>
  )

  return (
    <SecurityBlock title={t('Passkeys')}>
      {passkeys.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <UserRoundKey aria-hidden="true" className="h-9 w-9 text-tertiary" strokeWidth={1.5} />
          <div>
            <p className="text-[14px] font-medium text-main">{t('No passkeys')}</p>
            <p className="mx-auto mt-1 max-w-md text-[12.5px] text-tertiary">
              {enabled
                ? t('Use Touch ID, Windows Hello or a security key instead of a code.')
                : t(
                    'Use Touch ID, Windows Hello or a security key instead of a code. Available once two-step verification is on.',
                  )}
            </p>
          </div>
          {canAdd && addButton}
        </div>
      ) : (
        <>
          {passkeys.map((passkey) => (
            <SecurityRow
              key={passkey.id}
              icon={UserRoundKey}
              name={passkey.name}
              detail={t('Added {date}', { date: formatDate(passkey.createdAt) })}
              action={
                <RowMenu
                  label={t('More for {name}', { name: passkey.name })}
                  items={[
                    { label: t('Remove'), destructive: true, onClick: () => onRemove(passkey) },
                  ]}
                />
              }
            />
          ))}
          {canAdd && <div className="flex justify-end py-3">{addButton}</div>}
        </>
      )}
    </SecurityBlock>
  )
}
