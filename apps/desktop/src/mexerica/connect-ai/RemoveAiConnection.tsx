import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { t } from '../../i18n'

import { useBotsOn } from './bots'

import type { LocalEngine } from '../engine/contract'

export function RemoveAiConnection({
  profile,
  teamId,
  onClose,
  onRemove,
}: {
  profile?: LocalEngine['profiles'][number]
  teamId?: string
  onClose: () => void
  onRemove: (instanceId: string) => Promise<void>
}) {
  const affected = useBotsOn(teamId, profile?.runtimeId)
  const name = profile?.label ?? ''

  return (
    <AppAlertDialog
      open={Boolean(profile)}
      destructive
      title={t('Remove {name}?', { name })}
      description={
        <div className="space-y-2">
          {affected.length > 0 && (
            <p>
              {t('These Bots use {name} and will need another AI: {bots}', {
                name,
                bots: affected.join(', '),
              })}
            </p>
          )}
          {profile?.imported ? (
            <p>
              {t(
                'Only this connection is removed. The original key stays where it was saved before.',
              )}
            </p>
          ) : affected.length === 0 ? (
            <p>{t('{name} and its key are removed from this computer.', { name })}</p>
          ) : null}
        </div>
      }
      confirmLabel={t('Remove')}
      onConfirm={() => profile && onRemove(profile.instanceId)}
      onClose={onClose}
    />
  )
}
