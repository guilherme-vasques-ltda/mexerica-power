import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** The buttons beside the Connectors title: add a connector, or manage the connected ones. */
export function BrowseActions({ onAdd, onManage }: { onAdd: () => void; onManage: () => void }) {
  return (
    <div className="-mr-2 flex gap-2">
      <Button variant="secondary" onClick={onAdd}>
        {t('Add connector')}
      </Button>
      <Button variant="secondary" onClick={onManage}>
        {t('Manage connections')}
      </Button>
    </div>
  )
}
