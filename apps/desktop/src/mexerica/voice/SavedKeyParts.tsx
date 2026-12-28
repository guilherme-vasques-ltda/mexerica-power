import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { voiceKeyStatusText } from './providers'
import { useVoiceKeyChange } from './use-voice'

import type { SavedKey } from './saved-keys'
import type { KeyVault } from './use-voice'

export function KeysUnreadable({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <p className="text-[12px] text-error">{t('Could not load your saved keys.')}</p>
      <Button size="xs" variant="secondary" onClick={onRetry}>
        {t('Try again')}
      </Button>
    </div>
  )
}

/** Saved keys that can no longer be used here, each with its Remove button. */
export function RemovableKeys<P extends string>({
  userId,
  vault,
  keys,
  nameOf,
  hideKeySuffix,
}: {
  userId: string
  vault: KeyVault<P>
  keys: SavedKey<P>[]
  nameOf: (provider: P) => string
  hideKeySuffix: boolean
}) {
  const change = useVoiceKeyChange(userId, vault)

  return (
    <>
      {keys.map((saved) => (
        <div
          key={saved.provider}
          className="flex items-center justify-between gap-3 rounded-lg border border-main p-3"
        >
          <div>
            <div className="text-[13px] font-medium text-main">{nameOf(saved.provider)}</div>
            <div className="text-[12px] text-tertiary">
              {voiceKeyStatusText(saved.status, saved.last4, hideKeySuffix)}
            </div>
          </div>
          <Button
            size="xs"
            variant="ghost"
            disabled={Boolean(change.pending)}
            onClick={() => {
              if (!change.isBusy()) change.mutate({ kind: 'remove', provider: saved.provider })
            }}
          >
            {t('Remove')}
          </Button>
        </div>
      ))}
    </>
  )
}
