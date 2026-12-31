import { composerOf } from '../../components/agent/panel/modelSelectorParts'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/**
 * Opens the model list of this chat's own message box. A group's has none: there `openBot` shows the
 * Agent's details, where its model is.
 */
export function ChooseModelButton({ openBot }: { openBot?: () => void }) {
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={(event) => {
        const chip = composerOf(event.currentTarget)?.querySelector<HTMLElement>(
          '[data-model-chip]',
        )

        if (chip) chip.click()
        else openBot?.()
      }}
    >
      {t('Choose another model')}
    </Button>
  )
}
