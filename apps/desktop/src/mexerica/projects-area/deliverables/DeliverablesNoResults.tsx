import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

export function DeliverablesNoResults({
  emptyGroup,
  clear,
}: {
  emptyGroup: boolean
  clear: () => void
}) {
  if (emptyGroup)
    return (
      <p role="status" className="text-[13px] text-secondary">
        {t('No deliverables from this group.')}
      </p>
    )

  return (
    <p role="status" className="flex flex-wrap items-center gap-2 text-[13px] text-secondary">
      {t('No deliverables match these filters.')}
      <Button size="xs" variant="ghost" onClick={clear}>
        {t('Clear filters')}
      </Button>
    </p>
  )
}
