import { Checkbox } from '../../components/ui/checkbox'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { memberDisplayName, useTeamMembers } from '../../lib/bindingAccess'

import type { ProjectDraft } from './contract'

/** The teammates picked to see a project. */
export function MemberChecks({
  teamId,
  memberIds,
  onChange,
}: {
  teamId: string
  memberIds: string[]
  onChange: (patch: Partial<ProjectDraft>) => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const members = useTeamMembers(teamId).filter((member) => member.id !== userId)

  return (
    <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-surface-sunken p-2">
      {members.length === 0 && (
        <p className="text-[12px] text-secondary">{t('No one else in the team yet.')}</p>
      )}
      {members.map((member) => (
        <label key={member.id} className="flex items-center gap-2 text-[12px]">
          <Checkbox
            checked={memberIds.includes(member.id)}
            onCheckedChange={(checked) =>
              onChange({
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
  )
}
