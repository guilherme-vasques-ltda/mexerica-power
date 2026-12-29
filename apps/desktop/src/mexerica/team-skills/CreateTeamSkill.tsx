import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW } from '../../lib/query/client'
import { teamMembersQuery } from '../../lib/query/team'
import { canEditSkills } from '../../views/skills/skillsShared'

export type TeamSkillDraftOptions = { send: false; preserveDraft: true; teamId: string }

export function CreateTeamSkill({
  teamId,
  userId,
  onOpenDraft,
}: {
  teamId: string
  userId: string
  onOpenDraft: (prompt: string, options: TeamSkillDraftOptions) => void
}) {
  const client = useQueryClient()
  const access = useMutation({
    mutationFn: () => client.fetchQuery({ ...teamMembersQuery(teamId), ...NOW }),
  })

  function open() {
    access.mutate(undefined, {
      onSuccess: (members) => {
        if (!canEditSkills(members.find((member) => member.id === userId)?.role)) {
          toast.error(t('You need permission to edit team skills.'))

          return
        }
        onOpenDraft(
          t(
            'Create a team skill for me — ask me what workflow or convention it should teach, then write and save it.',
          ),
          { send: false, preserveDraft: true, teamId },
        )
      },
      onError: (error) => toast.apiError(t('Could not check'), error),
    })
  }

  return (
    <Button
      variant="primary"
      size="xs"
      className="shrink-0 whitespace-nowrap"
      disabled={access.isPending}
      onClick={open}
    >
      <Plus className="size-3.5" aria-hidden />
      {t('Create for team')}
    </Button>
  )
}
