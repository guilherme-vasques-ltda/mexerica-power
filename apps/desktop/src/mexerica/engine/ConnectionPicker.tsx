import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

/** After setting up a second installation the two credentials remain separately revocable. */
export function ConnectionPicker({
  external,
  select,
}: {
  external: boolean
  select: (value: boolean) => void
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {[false, true].map((value) => (
        <Button
          key={String(value)}
          type="button"
          className="!h-auto max-w-full !whitespace-normal py-1.5"
          size="sm"
          aria-pressed={external === value}
          variant={external === value ? 'primary' : 'secondary'}
          onClick={() => select(value)}
        >
          {value
            ? t('OpenCode — installed on this computer')
            : t('Mexerica Engine — included and tested')}
        </Button>
      ))}
    </div>
  )
}
