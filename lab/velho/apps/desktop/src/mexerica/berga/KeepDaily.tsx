import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** Fixes the summary at every day. Undone in the notice settings, where it is a switch. */
export function KeepDaily({ pending, onKeep }: { pending: boolean; onKeep: () => void }) {
  return (
    <Button size="xs" variant="secondary" disabled={pending} onClick={onKeep}>
      {t('Keep daily')}
    </Button>
  )
}
