import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { PageVersion } from './contract'
import type { choices } from './reference'

export function RevisionButtons({
  revision,
  options,
  disabled,
  change,
}: {
  revision: number
  options: NonNullable<ReturnType<typeof choices>>
  disabled: boolean
  change: (next: PageVersion) => void
}) {
  const button = (label: string, version: number, next?: PageVersion) => (
    <Button
      size="xs"
      variant={revision === version ? 'ghost' : 'secondary'}
      disabled={disabled || !next || revision === version}
      onClick={() => next && change(next)}
    >
      {label} · {t('Version {version}', { version: String(version) })}
    </Button>
  )

  return (
    <>
      {options.published !== null &&
        button(t('Published on the web'), options.published, options.online)}
      {button(t('Latest Revision'), options.latest.version, options.latest)}
    </>
  )
}
