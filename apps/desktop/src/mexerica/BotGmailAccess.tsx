import { Checkbox } from '../components/ui/checkbox'
import { AppSelect } from '../components/ui/select'
import { t } from '../i18n'

import { gmailManagedElsewhere } from './gmail-contract'
import { useGmailAccounts, useGmailChange } from './use-gmail-accounts'

import type { GmailAccount, GmailGrant } from './gmail-contract'

export function BotGmailAccess({
  teamId,
  botId,
  accounts,
  grant,
}: {
  teamId: string
  botId: string
  accounts: GmailAccount[]
  grant: GmailGrant
}) {
  const save = useGmailChange(teamId)
  const managedElsewhere = gmailManagedElsewhere(useGmailAccounts(teamId, true, botId))
  const active = accounts.find(({ id }) => id === grant.activeId)
  const grantedAccounts = accounts.filter(({ id }) => grant.ids.includes(id))
  const change = (ids: string[], activeId: string | null) =>
    save.mutate({ kind: 'grant', botId, grant: { ids, activeId, revision: grant.revision } })

  if (managedElsewhere) return null

  return (
    <div className="space-y-2 px-3 py-2 text-xs">
      <p className="font-medium text-main">{t('Gmail accounts')}</p>
      {accounts.length === 0 && (
        <p className="text-secondary">{t('Connect a Gmail account in Connectors first.')}</p>
      )}
      {accounts.map(({ id, displayName, login }) => (
        <label key={id} className="flex items-center gap-2 text-main">
          <Checkbox
            checked={grant.ids.includes(id)}
            disabled={save.isPending}
            onCheckedChange={(checked) => {
              const ids = checked
                ? [...grant.ids, id]
                : grant.ids.filter((granted) => granted !== id)
              const activeId =
                !checked && grant.activeId === id
                  ? null
                  : checked && !grant.ids.length
                    ? id
                    : (active?.id ?? null)

              change(ids, activeId)
            }}
          />
          <span className="min-w-0 truncate" title={login}>
            {displayName} <span className="text-secondary">· {login}</span>
          </span>
        </label>
      ))}
      {grantedAccounts.length > 0 && (
        <>
          <p className="text-secondary">{t('This Bot uses Gmail as')}</p>
          <AppSelect
            ariaLabel={t('This Bot uses Gmail as')}
            value={active?.id ?? ''}
            disabled={save.isPending}
            onValueChange={(id) => change(grant.ids, id || null)}
            options={[
              { value: '', label: t('No Gmail account selected') },
              ...grantedAccounts.map(({ id, displayName }) => ({ value: id, label: displayName })),
            ]}
            size="sm"
          />
        </>
      )}
    </div>
  )
}
