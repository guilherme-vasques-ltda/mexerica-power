import { Checkbox } from '../../../components/ui/checkbox'
import { AppSelect } from '../../../components/ui/select'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { readSidebarFavorites } from '../../../lib/sidebar-favorites/store'
import { favoriteSessionId } from '../../../lib/sidebarPinnedChats'
import { useServerProjects } from '../../projects/queries'

import { intervalLabel } from './director-labels'
import { DIRECTOR_INTERVALS, DIRECTOR_LIMITS } from './director-types'
import { DirectorModels } from './DirectorModels'
import { NumberChoice } from './NumberChoice'

import type { DirectorFocus, DirectorView } from './director-types'
import type { DirectorChange } from './useDirectorWrites'

type Props = {
  teamId: string
  userId: string
  view: DirectorView
  busy: boolean
  onSave: (change: DirectorChange) => void
}

function Interval({ view, busy, onSave }: Omit<Props, 'teamId' | 'userId'>) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[12.5px] font-medium text-primary">{t('Wakes every')}</span>
      <NumberChoice
        key={view.intervalMinutes}
        label={t('Wakes every')}
        inputLabel={t('Minutes (5 to 1440)')}
        value={view.intervalMinutes}
        steps={DIRECTOR_INTERVALS}
        min={DIRECTOR_LIMITS.interval.min}
        max={DIRECTOR_LIMITS.interval.max}
        format={intervalLabel}
        busy={busy}
        onSave={(intervalMinutes) => onSave({ intervalMinutes })}
      />
    </div>
  )
}

function pinnedIds(userId: string, teamId: string) {
  return readSidebarFavorites(userId, teamId)
    .map(favoriteSessionId)
    .filter((id): id is string => Boolean(id))
}

function Focus({ teamId, userId, view, busy, onSave }: Props) {
  const projects = useServerProjects(teamId)
  const focus = view.focus
  const choose = (kind: string) => {
    let next: DirectorFocus = { kind: 'all' }

    if (kind === 'pinned') next = { kind: 'pinned', sessionIds: pinnedIds(userId, teamId) }
    if (kind === 'projects') next = { kind: 'projects', projectIds: [] }
    onSave({ focus: next })
  }

  return (
    <section aria-labelledby="director-focus" className="flex flex-col gap-1.5">
      <h3 id="director-focus" className="text-[12.5px] font-semibold text-primary">
        {t('Where it can work')}
      </h3>
      <AppSelect
        size="sm"
        ariaLabel={t('Where it can work')}
        value={focus.kind}
        disabled={busy}
        options={[
          { value: 'all', label: t('All tasks') },
          { value: 'pinned', label: t('Pinned') },
          { value: 'projects', label: t('Custom (by project)') },
        ]}
        onValueChange={choose}
      />
      {focus.kind === 'projects' && (
        <ul className="flex flex-col gap-0.5">
          {projects.map((project) => {
            const on = focus.projectIds.includes(project.id)

            return (
              <li key={project.id}>
                <label className="flex items-center gap-2 text-[12.5px] text-primary">
                  <Checkbox
                    checked={on}
                    disabled={busy}
                    onCheckedChange={(checked) =>
                      onSave({
                        focus: {
                          kind: 'projects',
                          projectIds: checked
                            ? [...focus.projectIds, project.id]
                            : focus.projectIds.filter((id) => id !== project.id),
                        },
                      })
                    }
                  />
                  {project.name}
                </label>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-xs text-secondary">
        {t('It looks at tasks that have been still for at least 3 minutes and at most 7 days.')}
      </p>
    </section>
  )
}

function Limits({ view, busy, onSave }: Omit<Props, 'teamId' | 'userId'>) {
  const wakes = [...new Set([1, 3, 6, 12, 24, 48, view.dailyModelWakeLimit])].sort((a, b) => a - b)

  return (
    <section aria-labelledby="director-limits" className="flex flex-col gap-1.5">
      <h3 id="director-limits" className="text-[12.5px] font-semibold text-primary">
        {t('Limits')}
      </h3>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-primary">
        <span>{t('Wakes with a model per day')}</span>
        <AppSelect
          size="sm"
          ariaLabel={t('Wakes with a model per day')}
          value={String(view.dailyModelWakeLimit)}
          disabled={busy}
          options={wakes.map((n) => ({ value: String(n), label: String(n) }))}
          onValueChange={(value) => onSave({ dailyModelWakeLimit: Number(value) })}
        />
        <span>{t('Notices per day')}</span>
        <AppSelect
          size="sm"
          ariaLabel={t('Notices per day')}
          value={String(view.dailyNoticeLimit)}
          disabled={busy}
          options={Array.from({ length: 11 }, (_, n) => ({
            value: String(n),
            label: n === 0 ? t('None') : String(n),
          }))}
          onValueChange={(value) => onSave({ dailyNoticeLimit: Number(value) })}
        />
      </div>
    </section>
  )
}

/** The window's middle: when it wakes, with which models, where, and how often it may speak up. */
export function DirectorSettings(props: Props) {
  const { teamId, view, busy, onSave } = props

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Interval view={view} busy={busy} onSave={onSave} />
      <DirectorModels
        teamId={teamId}
        models={view.models}
        busy={busy}
        onSave={(models) => onSave({ models })}
      />
      <Focus {...props} />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-primary">
            {t('Offer to look after the open conversation')}
            <span className="ml-1.5 rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] text-secondary">
              {t('Coming soon')}
            </span>
          </p>
          <p className="text-xs text-secondary">
            {t('Saved now; the offer in the open conversation comes in a later version.')}
          </p>
        </div>
        <Switch
          checked={view.offerOpenChat}
          disabled={busy}
          label={t('Offer to look after the open conversation')}
          onChange={(offerOpenChat) => onSave({ offerOpenChat })}
        />
      </div>
      <Limits view={view} busy={busy} onSave={onSave} />
    </div>
  )
}
