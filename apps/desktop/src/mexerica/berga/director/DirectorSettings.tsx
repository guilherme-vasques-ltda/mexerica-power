import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { AppSelect } from '../../../components/ui/select'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { readSidebarFavorites } from '../../../lib/sidebar-favorites/store'
import { favoriteSessionId } from '../../../lib/sidebarPinnedChats'
import { useServerProjects } from '../../projects/queries'

import { DirectorModels } from './DirectorModels'

import type { DirectorFocus, DirectorView } from './director-types'
import type { DirectorChange } from './useDirectorWrites'

type Props = {
  teamId: string
  userId: string
  view: DirectorView
  busy: boolean
  onSave: (change: DirectorChange) => void
}

function pinnedIds(userId: string, teamId: string) {
  return [
    ...new Set(
      readSidebarFavorites(userId, teamId)
        .map(favoriteSessionId)
        .filter((id): id is string => Boolean(id)),
    ),
  ].slice(0, 50)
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
          { value: 'pinned', label: t('Selection from pinned conversations') },
          { value: 'projects', label: t('Custom (by project)') },
        ]}
        onValueChange={choose}
      />
      {focus.kind === 'pinned' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          <span>
            {t('Selected')} {focus.sessionIds.length}/50
          </span>
          <Button size="xs" variant="secondary" disabled={busy} onClick={() => choose('pinned')}>
            {t('Refresh')}
          </Button>
        </div>
      )}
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
        <span>{t('Times per day it can think')}</span>
        <AppSelect
          size="sm"
          ariaLabel={t('Times per day it can think')}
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

export function DirectorSettings(props: Props) {
  const { teamId, view, busy, onSave } = props

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {!view.managedModels && (
        <DirectorModels
          teamId={teamId}
          models={view.models}
          personalModels={view.personalModels}
          busy={busy}
          onSave={(models) => onSave({ models })}
        />
      )}
      <Focus {...props} />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-primary">
            {t('Offer to look after the open conversation')}
            <span className="ms-1.5 rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] text-secondary">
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
