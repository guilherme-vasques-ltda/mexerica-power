// Which Linear account reads the project: a row when there is one, a list when there are several.
import { Avatar } from '../../components/Avatar'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import type { LinkAccount } from '../../../shared/mexerica/project-issues/model'

const person = (account: LinkAccount) => account.linearUser ?? account.name
const kindName = (account: LinkAccount) =>
  account.source === 'workspace' ? t('Team account') : t('Personal account')
const detail = (account: LinkAccount) =>
  [account.organization?.name, kindName(account)].filter(Boolean).join(' · ')

export function LinkAccountField({
  accounts,
  value,
  onChange,
}: {
  accounts: LinkAccount[]
  value: string
  onChange: (id: string) => void
}) {
  const only = accounts.length === 1 ? accounts[0] : undefined

  return (
    <div className="grid gap-1">
      <span className="font-semibold text-main">{t('Account')}</span>
      {only ? (
        <div className="flex min-h-11 items-center gap-2.5">
          <span aria-hidden className="inline-flex shrink-0">
            <Avatar name={person(only)} size={28} className="rounded-full" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-main">{person(only)}</span>
            <span className="block truncate text-[12px] text-secondary">{detail(only)}</span>
          </span>
        </div>
      ) : (
        <AppSelect
          ariaLabel={t('Account')}
          value={value}
          onValueChange={onChange}
          options={accounts.map((account) => ({
            value: account.id,
            label: `${person(account)} · ${detail(account)}`,
          }))}
        />
      )}
      {accounts.find((account) => account.id === value)?.source === 'workspace' && (
        <p className="text-[12px] text-tertiary">
          {t('This is the team account: it only reads. Changes need your own account.')}
        </p>
      )}
    </div>
  )
}
