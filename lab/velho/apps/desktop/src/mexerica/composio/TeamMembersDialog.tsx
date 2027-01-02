import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'
import { memberDisplayName, useTeamMembers } from '../../lib/bindingAccess'

import { useSetTeamMembers } from './use-team-connections'

import type { TeamConnection } from './team-contract'

/** Saved against the list's revision read when it opened, so a list changed meanwhile is refused. */
export function TeamMembersDialog({
  teamId,
  connection,
  admin,
  onClose,
}: {
  teamId: string
  connection: TeamConnection
  admin: NonNullable<TeamConnection['admin']>
  onClose: () => void
}) {
  const members = useTeamMembers(teamId).filter((member) => !member.removedAt)
  const [opened] = useState(admin)
  const [chosen, setChosen] = useState(() => new Set(opened.memberAllowList))
  const save = useSetTeamMembers(teamId)

  return (
    <Modal open title={t('Who can use {name}', { name: connection.displayName })} onClose={onClose}>
      <form
        className="space-y-3 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (save.isPending) return
          save.mutate(
            { id: connection.id, members: [...chosen], revision: opened.listRevision },
            { onSuccess: onClose, onError: onClose },
          )
        }}
      >
        <p className="text-[12px] text-secondary">
          {t('Only the members chosen here use this connection, through the Bots they allow.')}
        </p>
        <div className="max-h-[320px] space-y-1 overflow-y-auto">
          {members.map((member) => (
            <label key={member.id} className="flex cursor-pointer items-center gap-3 px-2 py-1.5">
              <Checkbox
                checked={chosen.has(member.id)}
                onCheckedChange={(checked) =>
                  setChosen((current) => {
                    const next = new Set(current)

                    if (checked) next.add(member.id)
                    else next.delete(member.id)

                    return next
                  })
                }
              />
              <span className="min-w-0 flex-1 truncate text-[13px] text-main">
                {memberDisplayName(member)}
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={save.isPending}>
            {t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
