import { Checkbox } from '../../components/ui/checkbox'
import { AppSelect } from '../../components/ui/select'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { memberDisplayName, useTeamMembers } from '../../lib/bindingAccess'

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
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId).filter((member) => member.id !== userId)
  const change = onChange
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
        onValueChange={(value) => change({ visibility: value as ProjectVisibility })}
      />
      {visibility === 'members' && (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-surface-sunken p-2">
          {members.length === 0 && (
            <p className="text-[12px] text-secondary">{t('No one else in the team yet.')}</p>
          )}
          {members.map((member) => (
            <label key={member.id} className="flex items-center gap-2 text-[12px]">
              <Checkbox
                checked={memberIds.includes(member.id)}
                onCheckedChange={(checked) =>
                  change({
                    memberIds: checked
                      ? [...memberIds, member.id]
                      : memberIds.filter((id) => id !== member.id),
                  })
                }
              />
              {memberDisplayName(member)}
            </label>
          ))}
        </div>
      )}
      {visibility !== 'team' && (
        <p className="text-[12px] text-secondary">
          {t('Bots other people talk to can only join projects the whole team sees.')}
        </p>
      )}
    </div>
  )
}
