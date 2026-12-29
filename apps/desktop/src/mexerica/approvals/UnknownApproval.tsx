import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { PocketActions } from '../pocket/Pocket'

/** In place of Approve, for a waiting request that does not say what it would do. */
export function UnknownApproval({
  disabled,
  partial = false,
  onAskAgain,
  onDeny,
}: {
  disabled?: boolean
  /** It says something, but not all of it reached this screen. */
  partial?: boolean
  /** Ends this request, allowing nothing, and has the Bot ask once more; absent on an older server. */
  onAskAgain?: () => void
  onDeny: () => void
}) {
  return (
    <div className="mt-2 first:mt-0">
      <p className="text-[13px] text-main">
        {partial
          ? t('This request cannot be shown in full here, so it cannot be approved.')
          : t('This request does not say what it would do, so it cannot be approved.')}
      </p>
      <PocketActions>
        {onAskAgain && (
          <Button size="sm" type="button" disabled={disabled} onClick={onAskAgain}>
            {t('Ask the Bot to explain')}
          </Button>
        )}
        <Button size="sm" type="button" variant="secondary" disabled={disabled} onClick={onDeny}>
          {t('Deny')}
        </Button>
      </PocketActions>
    </div>
  )
}
