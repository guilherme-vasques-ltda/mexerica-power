import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { useUsageSpike } from './queries'
import { spikeAmounts, spikeBasis, spikeConversation, spikeTitle } from './words'

/** The switch in the Usage page and, while it is still today, what the notice said. */
export function UsageSpikeSetting({ teamId }: { teamId: string }) {
  const client = useQueryClient()
  const userId = useCurrentUser()?.id
  const { data } = useUsageSpike(teamId)
  const save = useMutation({
    mutationFn: (enabled: boolean) => window.api.mexericaSaveUsageSpike(teamId, enabled),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.usageSpike(teamId, userId) }),
    onError: (error) => toast.apiError(t('Could not save'), error),
  })

  if (!data) return null
  const enabled = save.isPending ? save.variables : data.enabled
  const notice = enabled ? data.notice : null

  return (
    <div className="mb-3 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-main">
            {t('Tell me when my use is far above my normal')}
          </p>
          <p className="mt-0.5 text-xs text-secondary">
            {t(
              'At most once a day, and only about your own use. It never stops or limits anything.',
            )}
          </p>
        </div>
        <Switch
          checked={enabled}
          label={t('Tell me when my use is far above my normal')}
          onChange={(next) => {
            if (!save.isPending) save.mutate(next)
          }}
        />
      </div>
      {notice && (
        <div
          role="status"
          className="rounded-lg bg-surface-sunken px-3 py-2.5 text-xs text-secondary"
        >
          <p className="text-[13px] font-semibold text-main">{spikeTitle(notice)}</p>
          {notice.conversation && <p className="mt-1">{spikeConversation(notice)}</p>}
          <p className="mt-1">{spikeAmounts(notice)}</p>
          {notice.unit === 'cost' && <p className="mt-1">{spikeBasis(notice)}</p>}
        </div>
      )}
    </div>
  )
}
