import { useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { prWatchOn, prWatchText } from './prWatch'

import type { PrWatch, SessionResource } from '../../api/session-resource-types'

/**
 * The watch's state and its switch, for one linked PR. The switch shows only to
 * the conversation's owner; everyone else reads the state alone.
 */
export function PrWatchSwitch({
  sessionId,
  teamId,
  resource,
  watch,
  canManage,
}: {
  sessionId: string
  teamId: string
  resource: SessionResource
  watch: PrWatch
  canManage: boolean
}) {
  const [override, setOverride] = useState<{ previous: PrWatch; saved: PrWatch } | null>(null)
  const shown = override?.previous === watch ? override.saved : watch
  const review = resource.pullReview
  const needsReview = review?.checksSettled === false || Boolean(review?.blockers.length)
  const textWatch =
    shown.status === 'green' && needsReview ? { ...shown, status: 'watching' as const } : shown
  const [saving, setSaving] = useState(false)
  const change = (enabled: boolean) => {
    setSaving(true)
    api.agentSetSessionResourceWatch(sessionId, teamId, resource.id, enabled).then(
      ({ resource: saved }) => {
        setSaving(false)
        if (saved.watch) setOverride({ previous: watch, saved: saved.watch })
      },
      (error: unknown) => {
        setSaving(false)
        toast.apiError(t('Could not change the review watch. Try again.'), error)
      },
    )
  }

  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate" role="status">
        {prWatchText(textWatch)}
      </span>
      {canManage && (
        <Switch
          checked={prWatchOn(shown)}
          disabled={saving}
          onChange={change}
          label={t('Watch review until green')}
        />
      )}
    </span>
  )
}
