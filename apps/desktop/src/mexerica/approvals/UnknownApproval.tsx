import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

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
    <div className="mt-2 flex flex-col gap-2.5">
      <p className="text-[12.5px] text-main">
        {partial
          ? t('This request cannot be shown in full here, so it cannot be approved.')
          : t('This request does not say what it would do, so it cannot be approved.')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {onAskAgain && (
          <Button
            size="sm"
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={onAskAgain}
          >
            {t('Ask the Bot to explain')}
          </Button>
        )}
        <Button size="sm" type="button" variant="secondary" disabled={disabled} onClick={onDeny}>
          {t('Deny')}
        </Button>
      </div>
    </div>
  )
}
