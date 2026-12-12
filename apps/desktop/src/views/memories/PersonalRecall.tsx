// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'

import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { AgentMemoryItem } from '../../api'
import type { RecallMode } from '../../mexerica/project-memory/contract'

export function PersonalRecall({
  teamId,
  memory,
  onChange,
}: {
  teamId: string
  memory: AgentMemoryItem
  onChange: (mode: RecallMode) => void
}) {
  const update = useMutation(
    {
      networkMode: 'always',
      gcTime: 0,
      mutationFn: (mode: RecallMode) => window.api.personalRecall(teamId, memory.id, mode),
      onSuccess: ({ recallMode }) => {
        onChange(recallMode)
        void queryClient.invalidateQueries({ queryKey: queryKeys.memoryScope(teamId, 'personal') })
      },
      onError: (error) =>
        toast.apiError(t('Could not update automatic recall'), error, {
          fallback: t('Try again.'),
        }),
    },
    queryClient,
  )
  const label = t('Automatic recall in private tasks')

  if (!memory.recallMode) return null

  return (
    <div className="space-y-2 border-b border-line-control pb-3">
      <div className="font-medium text-main">{label}</div>
      <AppSelect
        size="sm"
        ariaLabel={label}
        disabled={update.isPending}
        value={memory.recallMode}
        onValueChange={(value) => {
          if (value === 'off' || value === 'relevant' || value === 'profile') update.mutate(value)
        }}
        options={[
          { value: 'off', label: t('Search only') },
          { value: 'relevant', label: t('When relevant'), disabled: memory.text.length > 1000 },
          {
            value: 'profile',
            label: t('Include in my profile'),
            disabled: memory.type !== 'fact' || memory.text.length > 400,
          },
        ]}
      />
      <div className="text-xs leading-relaxed text-secondary">
        {t(
          'Up to 6 facts of 400 characters each. Relevant memories can contain up to 1,000 characters.',
        )}
      </div>
    </div>
  )
}
