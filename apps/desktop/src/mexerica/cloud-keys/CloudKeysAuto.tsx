// "Release on its own" on a project's Vault page: off until the person turns it on, on this computer.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { Switch } from '../../components/ui/Switch'
import { locale, t } from '../../i18n'
import { inWords } from '../projects-area/home/vault/in-words'

export function CloudKeysAuto({
  userId,
  projectId,
  names,
}: {
  userId: string
  projectId: string
  /** The person's own keys turned on in the project, as the page shows them now. */
  names: string[]
}) {
  const client = useQueryClient()
  const key = ['cloud-keys-auto', userId, projectId]
  const auto = useQuery({ queryKey: key, queryFn: () => window.api.cloudKeysAuto(projectId) })
  const set = useMutation({
    mutationFn: (on: boolean) => window.api.cloudKeysSetAuto(projectId, on ? names : null),
    onSuccess: (saved) => client.setQueryData(key, saved),
    onError: (error) => toast.apiError(t('Could not save your choice'), error),
  })
  const { until = null, names: held = [], releases = [] } = auto.data ?? {}
  const fresh = until === null ? [] : names.filter((name) => !held.includes(name))
  const day = (at: string) => new Date(at).toLocaleDateString(locale)
  const when = (at: string) =>
    new Date(at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })

  return (
    <section className="border-t border-line-control pt-4">
      <h3>{t('In Mexerica Cloud')}</h3>
      <p className="project-home-note">
        {t('Each job uses a new computer. You confirm the keys once per job.')}
      </p>
      <div className="flex items-center gap-3.5 py-2">
        <span className="grid min-w-0 flex-1">
          <strong>{t('Release on its own in this project')}</strong>
          <small className="text-secondary">
            {t('It stops asking. Needs a device of yours open')}
          </small>
        </span>
        <Switch
          checked={until !== null}
          disabled={auto.isPending || (until === null && names.length === 0)}
          saving={set.isPending}
          label={t('Release on its own in this project')}
          onChange={(on) => set.mutate(on)}
        />
      </div>
      <p className="text-[13px] text-warning">
        {t(
          'If someone breaks into the Mexerica server, they can get these keys without you noticing.',
        )}
      </p>
      {until !== null && (
        <p className="project-home-note">
          {t('Only on this computer, until {date}, for: {names}.', {
            date: day(until),
            names: inWords(held),
          })}
          {fresh.length > 0 && ` ${t('It still asks for: {names}.', { names: inWords(fresh) })}`}
        </p>
      )}
      {releases.length > 0 && (
        <details className="project-home-note">
          <summary>{t('Released on its own ({count})', { count: releases.length })}</summary>
          <ul>
            {releases.map((one) => (
              <li key={one.at}>
                {when(one.at)} · {one.taskTitle} · <span dir="ltr">{one.names.join(', ')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
