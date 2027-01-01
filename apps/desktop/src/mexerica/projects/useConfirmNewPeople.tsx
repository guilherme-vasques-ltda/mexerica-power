// Before people gain access to a shared project (MEP-2716): they read its whole conversation, so
// the save that adds them, or opens it to the team, is confirmed first.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { t } from '../../i18n'
import { memberDisplayName } from '../../lib/bindingAccess'
import { queryClient } from '../../lib/query/client'
import { teamMembersQuery } from '../../lib/query/team'

import { useCapability } from './queries'

import type { ProjectDraft, ServerProject } from './contract'

/** Who a save would let read a conversation they could not read before. */
export function newPeople(project: ServerProject | undefined, draft: ProjectDraft): string[] {
  if (!project || project.visibility === 'team' || draft.visibility !== 'members') return []
  const had = new Set(project.visibility === 'members' ? project.memberIds : [])

  return draft.memberIds.filter((id) => !had.has(id) && id !== project.createdBy)
}

/** A save that lets the whole team read a conversation only some could. */
export const opensToTeam = (project: ServerProject | undefined, draft: ProjectDraft) =>
  Boolean(project && project.visibility !== 'team' && draft.visibility === 'team')

export function useConfirmNewPeople(
  teamId: string,
  project: ServerProject | undefined,
  draft: ProjectDraft,
) {
  const talks = useCapability(teamId, 'talk')
  const [waiting, setWaiting] = useState<(() => void) | null>(null)
  const added = talks ? newPeople(project, draft) : []
  const opening = talks && opensToTeam(project, draft)
  const members = useQuery(
    { ...teamMembersQuery(teamId), enabled: added.length > 0 },
    queryClient,
  ).data
  const names = new Intl.ListFormat(document.documentElement.lang || undefined, {
    type: 'conjunction',
  }).format(
    added.map((id) => {
      const member = members?.find((one) => one.id === id)

      return member ? memberDisplayName(member) : id
    }),
  )

  return {
    confirm: (go: () => void) => {
      if (added.length || opening) setWaiting(() => go)
      else go()
    },
    dialog: (
      <AppAlertDialog
        open={Boolean(waiting)}
        icon={null}
        title={opening ? t('Open to the whole team?') : t('Add {name}?', { name: names })}
        description={
          opening
            ? t(
                'The whole team will read the whole conversation, including what was already written.',
              )
            : added.length > 1
              ? t(
                  'They will all read the whole project conversation, including what was written before.',
                )
              : t(
                  'They will read the whole project conversation, including what was already written.',
                )
        }
        confirmLabel={opening ? t('Open to the team') : t('Add')}
        onClose={() => setWaiting(null)}
        onConfirm={() => {
          setWaiting(null)
          waiting?.()
        }}
      />
    ),
  }
}
