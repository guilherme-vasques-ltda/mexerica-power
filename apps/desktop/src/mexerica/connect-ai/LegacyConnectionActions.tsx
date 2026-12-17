import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useBotsOn } from './bots'

import type { LocalEngine } from '../engine/contract'

export function LegacyConnectionAction({
  disabled,
  onAdopt,
}: {
  disabled: boolean
  onAdopt: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-control px-3 py-2 text-xs">
      <span>{t('A saved key is ready to connect.')}</span>
      <Button size="sm" type="button" disabled={disabled} onClick={onAdopt}>
        {t('Use Mexerica Engine')}
      </Button>
    </div>
  )
}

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
                'Only the Engine connection is removed. The original key stays with the previous runtime.',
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
