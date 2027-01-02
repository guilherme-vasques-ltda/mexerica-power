// A version is a suggestion for the team. Only a separate approval changes what runs.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { SkillInstructionsCompare } from '../skill-links/SkillInstructionsCompare'

import { askSkillApproval } from './asked'
import { skillApprovalQueueKey } from './query-keys'

import type { TeamSkillHistory } from '../../api'

export function RestoreInstructions({
  teamId,
  name,
  preview,
}: {
  teamId: string
  name: string
  preview: NonNullable<TeamSkillHistory['preview']>
}) {
  const [selected, setSelected] = useState<number>()
  const client = useQueryClient()
  const proposal = useMutation({
    mutationFn: (revision: number) =>
      window.api.mexericaSkillRestore(teamId, name, preview.base, revision),
    onError: (error) =>
      toast.apiError(t('Could not restore this version'), error, {
        fallback: t('This changed since you opened it. Check it again.'),
      }),
    onSuccess: async (decision, revision) => {
      toast.success(t('Version {n} suggested', { n: String(revision) }))
      await client.invalidateQueries({ queryKey: skillApprovalQueueKey(teamId) })
      askSkillApproval(decision)
    },
  })
  const old = preview.versions.find((entry) => entry.revision === selected)

  if (!preview.versions.length) return null

  return (
    <section className="space-y-2 text-xs">
      <h3 className="flex items-center gap-1.5 font-medium text-secondary">
        <History aria-hidden className="size-4 text-action-primary" />
        {t('Compare versions')}
      </h3>
      <div className="flex flex-wrap gap-1">
        {preview.versions.map(({ revision }) => (
          <Button
            key={revision}
            type="button"
            size="xs"
            variant={selected === revision ? 'primary' : 'secondary'}
            aria-pressed={selected === revision}
            disabled={proposal.isPending}
            onClick={() => setSelected(selected === revision ? undefined : revision)}
          >
            {t('Version {number}', { number: String(revision) })}
          </Button>
        ))}
      </div>
      {old && (
        <>
          <SkillInstructionsCompare
            instructions={{ current: preview.current, incoming: old.text, original: null }}
            titles={{
              current: t('Current'),
              incoming: t('Version {number}', { number: String(old.revision) }),
            }}
          />
          {!old.compatible ? (
            <p className="text-secondary">
              {t('Other files have changed. You can only compare these instructions.')}
            </p>
          ) : preview.pending || proposal.isSuccess ? (
            <p role="status" className="text-secondary">
              {t('New version waiting')}
            </p>
          ) : (
            <>
              <p className="text-secondary">
                {t('The approved version keeps working until an administrator approves this one.')}
              </p>
              <Button
                type="button"
                size="sm"
                disabled={proposal.isPending}
                onClick={() => proposal.mutate(old.revision)}
              >
                {t('Suggest version {n}', { n: String(old.revision) })}
              </Button>
            </>
          )}
        </>
      )}
    </section>
  )
}
