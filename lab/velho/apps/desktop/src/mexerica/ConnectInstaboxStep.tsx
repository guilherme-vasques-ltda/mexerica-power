import { Button } from '../components/ui/button'
import { t } from '../i18n'
import { StepActions } from '../views/settings/StepActions'

/** Where Boxes go only on the team's own instabox account and it has none yet: connect one first. */
export function ConnectInstaboxStep({
  footer,
  cancel,
  onBack,
  onConnect,
}: {
  footer: HTMLElement | null
  /** Opened on this step: its secondary action cancels instead of going Back. */
  cancel: boolean
  onBack: () => void
  onConnect: () => void
}) {
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] leading-5 text-secondary">
        {t(
          "Connect your team's instabox account to create a computer. instabox bills it to your account directly.",
        )}
      </p>
      <StepActions footer={footer} className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onBack}
          className="rounded-md px-3 py-1.5 text-[12.5px] text-secondary hover:bg-state-hover"
        >
          {cancel ? t('Cancel') : t('Back')}
        </button>
        <Button size="sm" type="button" onClick={onConnect}>
          {t('Connect instabox account')}
        </Button>
      </StepActions>
    </div>
  )
}
