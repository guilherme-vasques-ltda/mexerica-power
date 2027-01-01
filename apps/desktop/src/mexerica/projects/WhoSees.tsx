import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { MemberChecks } from './MemberChecks'

import type { ProjectDraft, ProjectVisibility } from './contract'

/** Who sees a project: the whole team, its maker only, or the people they pick. */
export function WhoSees({
  teamId,
  editable,
  visibility,
  memberIds,
  onChange,
}: {
  teamId: string
  editable: boolean
  visibility: ProjectVisibility
  memberIds: string[]
  onChange: (patch: Partial<ProjectDraft>) => void
}) {
  const visibilityOptions: { value: ProjectVisibility; label: string }[] = [
    { value: 'team', label: t('Everyone in the team') },
    { value: 'private', label: t('Only me') },
    { value: 'members', label: t('People I choose') },
  ]

  return (
    <div className="space-y-1.5">
      <div className="font-medium">{t('Who sees it')}</div>
      <AppSelect
        value={visibility}
        ariaLabel={t('Who sees it')}
        options={visibilityOptions}
        disabled={!editable}
        onValueChange={(value) => onChange({ visibility: value as ProjectVisibility })}
      />
      {visibility === 'members' && (
        <MemberChecks teamId={teamId} memberIds={memberIds} onChange={onChange} />
      )}
      {visibility !== 'team' && (
        <p className="text-[12px] text-secondary">
          {t('Bots other people talk to can only join projects the whole team sees.')}
        </p>
      )}
    </div>
  )
}
