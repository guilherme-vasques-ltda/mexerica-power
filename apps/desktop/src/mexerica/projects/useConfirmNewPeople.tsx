// Before people join a shared project (MEP-2716): they read its whole conversation, so the save
// that adds them is confirmed first.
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

export function useConfirmNewPeople(
  teamId: string,
  project: ServerProject | undefined,
  draft: ProjectDraft,
) {
  const talks = useCapability(teamId, 'talk')
  const [waiting, setWaiting] = useState<(() => void) | null>(null)
  const added = talks ? newPeople(project, draft) : []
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
      if (added.length) setWaiting(() => go)
      else go()
    },
    dialog: (
      <AppAlertDialog
        open={Boolean(waiting)}
        icon={null}
        title={t('Add {name}?', { name: names })}
        description={
          added.length > 1
            ? t(
                'They will all read the whole project conversation, including what was written before.',
              )
            : t(
                'They will read the whole project conversation, including what was already written.',
              )
        }
        confirmLabel={t('Add')}
        onClose={() => setWaiting(null)}
        onConfirm={() => {
          setWaiting(null)
          waiting?.()
        }}
      />
    ),
  }
}
