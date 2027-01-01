// Which of the person's own Vault items this project's work may use (MEP-2945). Names only: a value is
// never shown here, and turning one on does not share it with a computer.
import { useMutation, useQuery } from '@tanstack/react-query'

import { parseProjectVault } from '../../../../shared/mexerica/project-vault'
import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/Switch'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { request } from '../../projects/client'
import { projectKeys } from '../../projects/queries'
import { requestSettingsSection } from '../../settings-link/openSettings'

import type { ProjectVault } from '../../../../shared/mexerica/project-vault'

export function VaultPanel({ teamId, projectId }: { teamId: string; projectId: string }) {
  const userId = useCurrentUser()?.id ?? ''
  const key = [...projectKeys.all(teamId, userId), 'vault', projectId] as const
  const vault = useQuery(
    {
      queryKey: key,
      queryFn: async () =>
        parseProjectVault(await request(teamId, { kind: 'projectVault', projectId })),
      enabled: Boolean(teamId && userId),
      // Items come and go in the Vault itself.
      staleTime: 0,
    },
    queryClient,
  )
  const choose = useMutation(
    {
      mutationFn: async (items: string[]) =>
        parseProjectVault(await request(teamId, { kind: 'chooseVault', projectId, items })),
      onSuccess: (saved) => {
        queryClient.setQueryData<ProjectVault>(key, saved)
      },
      onError: (error) => {
        toast.apiError(t('Could not save your choice'), error)
      },
    },
    queryClient,
  )

  return (
    <div className="project-home-stack">
      <p className="project-home-note">
        {t('Keys and passwords this project’s work may use. The value never shows in the chat.')}
      </p>
      <section>
        <h3>{t('Only mine')}</h3>
        {vault.data && !vault.data.before && (
          <p className="project-home-note">
            {t('Only you use them, even in a team project. Nobody else sees your choice.')}
          </p>
        )}
        {vault.isPending && (
          <p className="project-home-note" role="status">
            {t('Loading…')}
          </p>
        )}
        {vault.isError && (
          <div role="alert">
            <p className="project-home-note">{t('Could not load your Vault items.')}</p>
            <Button size="sm" variant="ghost" onClick={() => void vault.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        )}
        {vault.data && (
          <Items
            vault={vault.data}
            saving={choose.isPending}
            onChoose={(items) => choose.mutate(items)}
          />
        )}
      </section>
      <section>
        <p className="project-home-note">
          {t(
            'Turning a key on does not share it with a computer: that is done in the Vault. Turning it off holds from the next time it is opened; one already open is removed when that request ends, or sooner if someone else writes.',
          )}
        </p>
        <p className="project-home-note">
          {t(
            'This says what the project may ask for. It does not keep apart Agents that run on the same computer.',
          )}
        </p>
        <button
          type="button"
          className="project-home-link"
          onClick={(event) =>
            requestSettingsSection('account.vault', undefined, event.currentTarget)
          }
        >
          {t('Open the Vault')}
        </button>
      </section>
    </div>
  )
}

function Items({
  vault: { items, before, opened },
  saving,
  onChoose,
}: {
  vault: ProjectVault
  saving: boolean
  onChoose: (items: string[]) => void
}) {
  if (items.length === 0)
    return <p className="project-home-note">{t('You have no keys in the Vault yet.')}</p>

  return (
    <>
      {before && (
        <div role="status" className="grid justify-items-start gap-2">
          <p className="project-home-note">
            {t(
              'You have not chosen yet, so this project uses every key you share with the computer, as before. Other people in the project can use them too, when they ask an Agent. Once you choose, only the keys turned on are used, and only by you.',
            )}
          </p>
          <Button
            size="sm"
            variant="secondary"
            disabled={saving}
            onClick={() => onChoose(items.map((item) => item.id))}
          >
            {t('Keep them all, only for me')}
          </Button>
        </div>
      )}
      {opened && (
        <p className="project-home-note" role="status">
          {t(
            'Other people can see this project now, so it stopped using your keys. Turn on the ones it may use.',
          )}
        </p>
      )}
      <ul className="project-home-rows">
        {items.map(({ id, name, on }) => (
          <li key={id}>
            <div className="justify-between">
              <span className="grid min-w-0">
                <strong className="break-all font-mono" dir="ltr">
                  {name}
                </strong>
                <small>{on ? t('Agents may use it') : t('Agents do not use it')}</small>
              </span>
              <Switch
                checked={on}
                saving={saving}
                label={t('Let this project use {name}', { name })}
                onChange={(next) =>
                  onChoose(
                    items
                      .filter((item) => (item.id === id ? next : item.on))
                      .map((item) => item.id),
                  )
                }
              />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
