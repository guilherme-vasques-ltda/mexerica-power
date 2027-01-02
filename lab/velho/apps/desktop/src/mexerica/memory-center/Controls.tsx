// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

export function ReadStatus({
  query,
}: {
  query: { isError: boolean; refetch: () => Promise<unknown> }
}) {
  return query.isError ? (
    <div role="alert" className="flex items-center gap-2 text-status-danger">
      {t('Could not load this section.')}
      <Button size="xs" variant="secondary" onClick={() => void query.refetch()}>
        {t('Retry')}
      </Button>
    </div>
  ) : (
    <p role="status" className="text-tertiary">
      {t('Loading…')}
    </p>
  )
}

type ExpiryProps = { value: string; onChange: (value: string) => void; label?: string }

export function Expiry({ value, onChange, label = t('Valid until (optional)') }: ExpiryProps) {
  return (
    <label className="block space-y-1 text-xs text-secondary">
      <span>{label}</span>
      <input
        type="datetime-local"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${fieldClass} h-8`}
      />
    </label>
  )
}
