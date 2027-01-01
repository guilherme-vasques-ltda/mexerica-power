import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { Notice } from '../model-retirement/ModelRetirementNotice'

export function ModelOffNotice({ onChoose }: { onChoose?: () => void }) {
  return (
    <Notice
      blocking
      title={t('This model is not available right now. Choose another one to continue.')}
      detail={
        onChoose
          ? t('Your message is kept here and goes as soon as you choose.')
          : t('Only the owner can choose another one. Messages wait here until then.')
      }
    >
      {onChoose && (
        <Button size="sm" variant="secondary" className="shrink-0" onClick={onChoose}>
          {t('Choose another model')}
        </Button>
      )}
    </Notice>
  )
}
